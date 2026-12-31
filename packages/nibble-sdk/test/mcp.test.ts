/** An agent that uses the MCP tools to pay a real `Merchant`, on a chain that lives in memory. */
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, beforeEach, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { sqliteStore } from '@nibble/core/store'
import { Merchant } from '@nibble/merchant'
import { Address, Keypair, nativeToScVal } from '@stellar/stellar-sdk'
import deployment from '../../../deployments/testnet.json' with { type: 'json' }
import { FakeChain, randomContract } from '../../merchant/test/fake-chain.ts'
import { FakeVault } from '../../merchant/test/fake-vault.ts'
import { connectAgent } from '../src/connect.ts'
import { createServer } from '../src/server.ts'
import { Wallet } from '../src/wallet.ts'

const SHOP = 'https://shop.test'
const QUOTE = `${SHOP}/quote`
const shop = Keypair.random()
const token = randomContract()
const chain = new FakeChain()
const chainFetch = globalThis.fetch
after(() => chain.restore())

let merchant: Merchant
let requests: Request[]
let answer: () => Response
let price: string
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init)
  if (!request.url.startsWith(SHOP)) return chainFetch(request)
  requests.push(request.clone())
  if (request.url.endsWith('/free')) return answer()
  const payment = await merchant.charge(request, price)
  return payment.paid ? payment.respond(answer()) : payment.response
}) as typeof fetch

let directory: string
beforeEach(() => {
  chain.channels.clear()
  chain.contracts.clear()
  chain.code.clear()
  chain.events.length = 0
  requests = []
  price = '0.001'
  answer = () => Response.json({ price: '1' })
  merchant = new Merchant({ secret: shop.secret(), token, store: sqliteStore(':memory:') })
  directory = join(mkdtempSync(join(tmpdir(), 'nibble-')), 'home')
})
afterEach(() => rmSync(join(directory, '..'), { recursive: true }))

async function start() {
  const wallet = new Wallet(directory)
  const client = new Client({ name: 'test', version: '1' })
  const [ours, theirs] = InMemoryTransport.createLinkedPair()
  await Promise.all([createServer(wallet).connect(theirs), client.connect(ours)])
  const call = async (name: string, args = {}) => {
    const result = await client.callTool({ name, arguments: args })
    const { text } = (result.content as { text: string }[])[0]!
    return { failed: result.isError === true, text, json: () => JSON.parse(text) }
  }
  return { wallet, client, call }
}

const agentUpdated = (agent: string) => [nativeToScVal('agent_updated', { type: 'symbol' }), Address.fromString(agent).toScVal()]

/** A vault whose owner has just added this agent in the app. */
function addTo(wallet: Wallet, { code = deployment.vaultWasmHash, strategy = deployment.demo.strategy, agent = wallet.address } = {}): FakeVault {
  const vault = new FakeVault(chain, agent, token)
  vault.strategy = strategy
  vault.merchants = [shop.publicKey()]
  chain.code.set(vault.address, code)
  chain.events.push({ contract: vault.address, topics: agentUpdated(wallet.address), value: nativeToScVal(null) })
  return vault
}

test('once the owner has added the agent, it finds its vault, pays, and goes on after a restart', async () => {
  const { wallet, call } = await start()
  const fresh = (await call('nibble_status')).json()
  assert.deepEqual([fresh.address, fresh.vault, fresh.budget], [wallet.address, null, null])
  assert.match(fresh.next, new RegExp(`add ${wallet.address} as an agent in the Nibble app`))
  const early = await call('nibble_fetch', { url: QUOTE })
  assert.ok(early.failed && early.text.includes(wallet.address))

  const vault = addTo(wallet)
  // It does not even have to ask for the status first.
  const bought = (await call('nibble_fetch', { url: QUOTE })).json()
  assert.deepEqual(bought, { status: 200, paid: '0.001 USDC', body: '{"price":"1"}' })
  const ready = (await call('nibble_status')).json()
  assert.deepEqual([ready.vault, ready.maxPrice, ready.next], [vault.address, '0.01', 'You are ready to pay.'])
  // The rest of what is set aside with the shop counts too.
  assert.deepEqual([ready.budget.available, ready.budget.yieldLeft], ['0.099', '0'])

  chain.events.length = 0
  const later = await start()
  assert.equal(later.wallet.address, wallet.address)
  assert.equal((await later.call('nibble_fetch', { url: QUOTE })).json().paid, '0.001 USDC')
  // The second run went on with the channel of the first.
  assert.deepEqual(vault.calls, ['open_channel'])
})

test('contracts of strangers that claim to have added the agent do not count', async () => {
  const { wallet, call } = await start()
  addTo(wallet, { code: 'ab'.repeat(32) })
  addTo(wallet, { strategy: randomContract() })
  addTo(wallet, { agent: Keypair.random().publicKey() })
  assert.equal((await call('nibble_status')).json().vault, null)
  const real = addTo(wallet, { strategy: deployment.blend.strategy })
  addTo(wallet, { code: 'cd'.repeat(32) })
  assert.equal((await call('nibble_status')).json().vault, real.address)
})

test('with several vaults the owner chooses, and a removed agent moves on', async () => {
  const { wallet, call } = await start()
  const [first, second] = [addTo(wallet), addTo(wallet)]
  const open = (await call('nibble_status')).json()
  assert.deepEqual([open.vault, open.choices], [null, [second.address, first.address]])
  assert.equal((await call('nibble_setup', { vault: first.address })).json().next, 'You are ready to pay.')

  chain.contracts.get(first.address)!.get_agents = () => nativeToScVal({})
  assert.equal((await call('nibble_status')).json().vault, second.address)
})

test('the budget is what the vault releases today', async () => {
  const { wallet, call } = await start()
  const vault = addTo(wallet)
  const status = async () => (await call('nibble_status')).json()
  vault.credit = 20_000n
  assert.equal((await status()).budget.available, '0.002')
  vault.credit = 0n
  assert.match((await status()).next, /nothing to spend/)
  vault.credit = 1_000_000n
  vault.dailyLimit = 30_000n
  assert.equal((await status()).budget.available, '0.003')
  vault.active = false
  const stopped = await status()
  assert.equal(stopped.budget.available, '0')
  assert.match(stopped.next, /stopped you/)
})

test('no tool ever shows the secret key', async () => {
  const { wallet, client, call } = await start()
  const secret = readFileSync(join(directory, 'secret'), 'utf8')
  assert.equal(Keypair.fromSecret(secret).publicKey(), wallet.address)
  const early = await call('nibble_fetch', { url: QUOTE })
  addTo(wallet)
  const answers = [
    JSON.stringify(await client.listTools()),
    early.text,
    (await call('nibble_status')).text,
    (await call('nibble_setup', { maxPrice: '0.02' })).text,
    (await call('nibble_fetch', { url: QUOTE })).text,
  ]
  assert.ok(answers.every((text) => !text.includes(secret)))
  const sent = await Promise.all(requests.map(async (request) => JSON.stringify([...request.headers]) + (await request.text())))
  assert.ok(sent.length > 0 && sent.every((text) => !text.includes(secret)))
})

test('an agent that was added in the app brings its key along', () => {
  const key = Keypair.random()
  const file = join(directory, '..', '.env')
  for (const line of [`AGENT_SECRET=${key.secret()}`, `OTHER=1\nexport AGENT_SECRET="${key.secret()}"\r\nLAST=2`]) {
    writeFileSync(file, line)
    assert.equal(new Wallet(directory, file).address, key.publicKey())
    assert.equal(new Wallet(directory).address, key.publicKey(), 'and keeps it')
    assert.equal(new Wallet(directory, file).address, key.publicKey(), 'and may be told twice')
    rmSync(directory, { recursive: true })
  }
})

test('a key from a file never replaces the one that is there, and no error repeats it', () => {
  const first = new Wallet(directory).address
  const file = join(directory, '..', '.env')
  const secret = Keypair.random().secret()
  writeFileSync(file, `AGENT_SECRET=${secret}`)
  assert.throws(() => new Wallet(directory, file), (error: Error) => error.message.includes(first) && !error.message.includes(secret))
  assert.equal(new Wallet(directory).address, first)

  const fresh = join(directory, '..', 'fresh')
  const mistyped = secret.slice(0, -1) + (secret.endsWith('A') ? 'B' : 'A')
  for (const content of ['', 'AGENT_SECRET=', '# AGENT_SECRET=x', `AGENT_SECRET=${mistyped}`, `AGENT_SECRET=${first}`]) {
    writeFileSync(file, content)
    assert.throws(() => new Wallet(fresh, file), (error: Error) => /AGENT_SECRET/.test(error.message) && !error.message.includes(secret.slice(0, -1)))
    assert.ok(!existsSync(fresh), 'nothing is created on the way')
  }
})

test('only the owner of the computer can read the files', async () => {
  const { wallet, call } = await start()
  addTo(wallet)
  await call('nibble_status')
  assert.equal(statSync(directory).mode & 0o777, 0o700)
  for (const file of ['secret', 'settings.json']) assert.equal(statSync(join(directory, file)).mode & 0o777, 0o600)
  // No drafts are left behind.
  assert.deepEqual(readdirSync(directory).filter((name) => /\.[0-9a-f-]{36}$/.test(name)), [])
})

test('two agents in one folder share a key and never pay at the same time', async () => {
  const [one, two] = [await start(), await start()]
  assert.equal(one.wallet.address, two.wallet.address)
  const vault = addTo(one.wallet)
  const buying = [one, two, one, two].map(({ call }) => call('nibble_fetch', { url: QUOTE }))
  assert.deepEqual((await Promise.all(buying)).map((result) => result.failed || result.json().paid), Array(4).fill('0.001 USDC'))
  assert.deepEqual(vault.calls, ['open_channel'])
})

test('a price above the maximum is refused', async () => {
  const { wallet, call } = await start()
  const vault = addTo(wallet)
  await call('nibble_setup', { maxPrice: '0.0009' })
  const refused = await call('nibble_fetch', { url: QUOTE })
  assert.ok(refused.failed)
  assert.match(refused.text, /above this agent's maximum/)
  assert.deepEqual(vault.calls, [])
})

test('a wrong setting changes nothing', async () => {
  const { wallet, call } = await start()
  const vault = addTo(wallet)
  await call('nibble_setup', { maxPrice: '0.02' })
  const wrong = [
    { vault: shop.publicKey() },
    { vault: `${vault.address}A` },
    ...['0', '-1', '1e9', '0.00000001', ''].map((maxPrice) => ({ maxPrice })),
  ]
  for (const change of wrong) assert.ok((await call('nibble_setup', change)).failed, JSON.stringify(change))
  const { vault: address, maxPrice } = (await call('nibble_status')).json()
  assert.deepEqual([address, maxPrice], [vault.address, '0.02'])
})

test('requests reach the site as asked, and long answers are cut', async () => {
  const { wallet, call } = await start()
  addTo(wallet)
  answer = () => new Response('x'.repeat(50_007), { status: 404 })
  const url = `${SHOP}/free`
  const result = (await call('nibble_fetch', { url, method: 'POST', headers: { 'X-Test': 'yes' }, body: 'hello' })).json()
  assert.deepEqual([result.status, result.paid], [404, 'nothing'])
  assert.match(result.body, /^x{50000}… \(7 more characters\)$/)
  assert.deepEqual([requests[0]!.method, requests[0]!.headers.get('X-Test'), await requests[0]!.text()], ['POST', 'yes', 'hello'])
  assert.ok((await call('nibble_fetch', { url: 'file:///etc/passwd' })).failed)
})

test('with only a vault, the SDK pays up to the default price and refuses more', async () => {
  const key = Keypair.random()
  const vault = new FakeVault(chain, key.publicKey(), token)
  vault.merchants = [shop.publicKey()]
  const agent = connectAgent({ vault: vault.address, secret: key.secret(), store: sqliteStore(':memory:') })
  assert.deepEqual(await (await agent.fetch(QUOTE)).json(), { price: '1' })
  assert.equal(agent.spent, '0.001')
  price = '0.0100001'
  await assert.rejects(agent.fetch(QUOTE), /above this agent's maximum of 0.01/)
})
