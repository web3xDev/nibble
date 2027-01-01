/** Each test is something a dishonest or unlucky customer could do to a merchant. */
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { closeRequestMessage, toUnits } from '@nibble/core'
import { sqliteStore, type Store } from '@nibble/core/store'
import { Mppx, stellar } from '@stellar/mpp/channel/client'
import { Keypair } from '@stellar/stellar-sdk'
import { Store as MppStore } from 'mppx'
import { Merchant, type MerchantOptions } from '../src/index.ts'
import { FakeChain, LEDGER, randomContract, type FakeChannel } from './fake-chain.ts'

const URL_ = 'https://shop.test/quote'
const PRICE = '0.001'
const UNITS = 10_000n
const shop = Keypair.random()
const token = randomContract()

const chain = new FakeChain()
after(() => chain.restore())
let merchant: Merchant
let store: Store

function openShop(options: Partial<MerchantOptions> = {}) {
  const challengeSecret = 'test-challenge-secret-32-characters!'
  return new Merchant({ secret: shop.secret(), token, store, challengeSecret, ...options })
}

beforeEach(() => {
  chain.channels.clear()
  chain.online = true
  chain.failOnLedger = false
  chain.delayMs = 0
  store = sqliteStore(':memory:')
  merchant = openShop()
})

/** A customer whose channel holds enough for ten payments. */
function customer(overrides: Partial<FakeChannel> = {}) {
  const key = Keypair.random()
  const channel = chain.add({ token, recipient: shop.publicKey(), key: key.publicKey(), ...overrides })
  return { key, channel, client: wallet(key, channel) }
}

type Customer = ReturnType<typeof customer>

function wallet(key: Keypair, channel: string) {
  const method = stellar.channel({
    commitmentKey: key,
    allowedChannels: [channel],
    store: MppStore.memory(),
    network: 'stellar:testnet',
  })
  return Mppx.create({ polyfill: false, methods: [method] })
}

function request(channel?: string, authorization?: string) {
  const headers = new Headers()
  if (channel) headers.set('X-Channel', channel)
  if (authorization) headers.set('Authorization', authorization)
  return new Request(URL_, { headers })
}

async function ask(channel?: string, authorization?: string, price = PRICE) {
  const result = await merchant.charge(request(channel, authorization), price)
  const response = result.paid ? result.respond(Response.json({})) : result.response
  const body = (await response.clone().json().catch(() => ({}))) as { error?: string }
  return { paid: result.paid, status: response.status, error: body.error, response }
}

async function pay({ client, channel }: Customer, context?: { cumulativeAmount: string }, price = PRICE) {
  const { response } = await ask(channel, undefined, price)
  return ask(channel, await client.createCredential(response, context), price)
}

async function signedTotal(channel: string) {
  return (await store.get(`stellar:channel:cumulative:${channel}`))?.amount
}

test('two agents pay the same merchant, each from its own channel', async () => {
  const [a, b] = [customer(), customer()]
  for (let i = 0; i < 3; i++) assert.equal((await pay(a)).paid, true)
  assert.equal((await pay(b)).paid, true)
  assert.deepEqual([await signedTotal(a.channel), await signedTotal(b.channel)], ['30000', '10000'])
})

test('nothing is served without a channel or a payment', async () => {
  const { channel } = customer()
  assert.deepEqual((({ paid, status, error }) => ({ paid, status, error }))(await ask()), {
    paid: false,
    status: 402,
    error: 'channel_required',
  })
  const unpaid = await ask(channel)
  assert.equal(unpaid.paid, false)
  assert.ok(unpaid.response.headers.has('WWW-Authenticate'))
  assert.equal((await ask(channel, 'Payment garbage')).paid, false)
})

test('channels that could not pay this merchant are rejected', async () => {
  const bad: Partial<FakeChannel>[] = [
    { wasmHash: 'ab'.repeat(32) },
    { recipient: Keypair.random().publicKey() },
    { token: randomContract() },
    { refundWait: 59 },
  ]
  for (const overrides of bad) {
    const { channel } = customer(overrides)
    assert.equal((await ask(channel)).error, 'channel_rejected', JSON.stringify(overrides))
  }
  for (const address of [randomContract(), shop.publicKey(), 'nonsense']) {
    assert.equal((await ask(address)).error, 'channel_rejected')
  }
})

test('a second token is accepted only when the merchant lists it', async () => {
  const other = randomContract()
  merchant = openShop({ alsoAccept: [other] })
  assert.equal((await pay(customer({ token: other }))).paid, true)
  assert.equal((await pay(customer())).paid, true)
  assert.equal((await ask(customer({ token: randomContract() }).channel)).error, 'channel_rejected')
})

test('an agent cannot sign for more than its channel holds', async () => {
  const agent = customer({ balance: 3n * UNITS })
  // One huge signature would be valid, but could never be collected.
  assert.equal((await pay(agent, { cumulativeAmount: '1000000000' })).error, 'channel_exhausted')
  assert.equal(await signedTotal(agent.channel), undefined)
  for (let i = 0; i < 3; i++) assert.equal((await pay(agent)).paid, true)
  assert.equal((await ask(agent.channel)).error, 'channel_exhausted')
  // A top-up is noticed at once.
  chain.channels.get(agent.channel)!.balance += UNITS
  assert.equal((await pay(agent)).paid, true)
})

test('money the merchant already collected does not count twice', async () => {
  const agent = customer({ balance: UNITS, withdrawn: 5n * UNITS })
  assert.equal((await pay(agent, { cumulativeAmount: String(7n * UNITS) })).error, 'channel_exhausted')
  assert.equal((await pay(agent, { cumulativeAmount: String(6n * UNITS) })).paid, true)
})

test('a payment cannot be reused', async () => {
  const { client, channel } = customer()
  const credential = await client.createCredential((await ask(channel)).response)
  assert.equal((await ask(channel, credential)).paid, true)
  for (let i = 0; i < 3; i++) assert.equal((await ask(channel, credential)).paid, false)
  assert.equal(await signedTotal(channel), '10000')
})

test('sending one payment many times at once buys one response', async () => {
  const { client, channel } = customer()
  const credential = await client.createCredential((await ask(channel)).response)
  const results = await Promise.all(Array.from({ length: 20 }, () => ask(channel, credential)))
  assert.equal(results.filter((result) => result.paid).length, 1)
})

test('a cheap payment does not buy an expensive response', async () => {
  const { client, channel } = customer()
  const cheap = await client.createCredential((await ask(channel, undefined, '0.0001')).response)
  assert.equal((await ask(channel, cheap, PRICE)).paid, false)
  // Neither does signing less than the price.
  const agent = customer()
  assert.equal((await pay(agent, { cumulativeAmount: '1' })).paid, false)
})

test('a payment signed with another key is rejected', async () => {
  const { channel } = customer()
  const thief = { key: Keypair.random(), channel, client: wallet(Keypair.random(), channel) }
  assert.equal((await pay(thief)).paid, false)
  assert.equal(await signedTotal(channel), undefined)
})

test('a payment for one channel cannot be used with another', async () => {
  const [a, b] = [customer(), customer()]
  const credential = await a.client.createCredential((await ask(a.channel)).response)
  assert.equal((await ask(b.channel, credential)).paid, false)
})

test('service stops when the funder starts to take the money back', async () => {
  const agent = customer()
  assert.equal((await pay(agent)).paid, true)
  chain.channels.get(agent.channel)!.closesAt = LEDGER + 60
  const later = Date.now() + 6_000
  const realNow = Date.now
  Date.now = () => later
  try {
    const result = await ask(agent.channel)
    assert.deepEqual([result.status, result.error], [409, 'channel_closed'])
  } finally {
    Date.now = realNow
  }
})

test('a closing channel is not accepted in the first place', async () => {
  const { channel } = customer({ closesAt: LEDGER + 60 })
  assert.equal((await ask(channel)).error, 'channel_closed')
})

test('a restart neither forgets payments nor accepts old ones', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'nibble-')), 'shop.db')
  store = sqliteStore(path)
  merchant = openShop()
  const agent = customer()
  const credential = await agent.client.createCredential((await ask(agent.channel)).response)
  assert.equal((await ask(agent.channel, credential)).paid, true)

  store = sqliteStore(path)
  merchant = openShop()
  await merchant.start()
  merchant.stop()
  assert.deepEqual(
    (await merchant.channels()).map(({ channel, signed }) => ({ channel, signed })),
    [{ channel: agent.channel, signed: '0.001' }],
  )
  assert.equal((await ask(agent.channel, credential)).paid, false)
  assert.equal((await pay(agent)).paid, true)
  assert.equal(await signedTotal(agent.channel), '20000')
})

/** Runs a check as if half a minute had passed, when channels are read again. */
async function later(check: () => Promise<unknown>) {
  const realNow = Date.now
  const now = Date.now() + 31_000
  Date.now = () => now
  try {
    await check()
  } finally {
    Date.now = realNow
  }
}

const askToClose = ({ key, channel }: Customer) => {
  const timestamp = Date.now()
  const signature = Buffer.from(key.sign(closeRequestMessage(channel, timestamp))).toString('hex')
  const body = JSON.stringify({ channel, timestamp, signature })
  return merchant.handleClose(new Request(URL_, { method: 'POST', body }))
}

test('asking to close while the first payments arrive does not make them free', async () => {
  const agent = customer()
  const payments: string[] = []
  for (let i = 1n; i <= 10n; i++) {
    const { response } = await ask(agent.channel)
    payments.push(await agent.client.createCredential(response, { cumulativeAmount: String(i * UNITS) }))
  }
  chain.delayMs = 40
  const paying = payments.map((payment) => ask(agent.channel, payment))
  await new Promise((resolve) => setTimeout(resolve, 20))
  // The close overtakes the payments, which are still waiting for the chain.
  chain.delayMs = 1
  await askToClose(agent)
  const served = (await Promise.all(paying)).filter((result) => result.paid).length
  chain.delayMs = 0
  assert.ok(served > 0)
  const state = chain.channels.get(agent.channel)!
  state.closesAt = LEDGER + 60
  await later(() => merchant.watch())
  assert.equal(state.withdrawn, BigInt(served) * UNITS)
})

test('a channel without payments can still be used after a close request', async () => {
  const events: string[] = []
  merchant = openShop({ onEvent: ({ type }) => events.push(type) })
  const agent = customer()
  await ask(agent.channel)
  assert.deepEqual(await (await askToClose(agent)).json(), { hash: null })
  assert.ok(!events.includes('closed'), 'a channel that stays open is not announced as closed')
  assert.equal((await pay(agent)).paid, true)
})

test('a start while the chain is unreachable does not lose sight of channels', async () => {
  const agent = customer()
  await pay(agent)
  merchant = openShop()
  chain.online = false
  await merchant.start()
  merchant.stop()
  chain.online = true
  const state = chain.channels.get(agent.channel)!
  state.closesAt = LEDGER + 60
  await merchant.watch()
  assert.equal(state.withdrawn, UNITS)
})

test('collecting offers enough to get through a busy network', async () => {
  const agent = customer()
  await pay(agent)
  await askToClose(agent)
  // The same as every vault transaction. The minimum of 100 gets stuck when testnet is busy.
  assert.ok(chain.fees.get(shop.publicKey())! >= 1_000_000)
})

test('money that was refunded first is not reported as collected', async () => {
  const collected: string[] = []
  merchant = openShop({ onEvent: (event) => event.type === 'closed' && collected.push(event.collected) })
  const agent = customer()
  await pay(agent)
  Object.assign(chain.channels.get(agent.channel)!, { balance: 0n, closesAt: LEDGER })
  await later(() => merchant.watch())
  assert.deepEqual(collected, ['0'])
})

test('money can still be collected late, until the funder takes it', async () => {
  const agent = customer()
  await pay(agent)
  const state = chain.channels.get(agent.channel)!
  state.closesAt = LEDGER
  await later(() => merchant.watch())
  assert.equal(state.withdrawn, UNITS)
})

test('a transaction that fails on the ledger does not count as collected', async () => {
  const agent = customer()
  await pay(agent)
  chain.failOnLedger = true
  assert.equal((await askToClose(agent)).status, 502)
  chain.failOnLedger = false
  await merchant.watch()
  assert.equal(chain.channels.get(agent.channel)!.withdrawn, UNITS)
})

test('a started merchant collects on its own', async (t) => {
  const agent = customer()
  await pay(agent)
  chain.channels.get(agent.channel)!.closesAt = LEDGER + 60
  t.mock.timers.enable({ apis: ['setInterval'] })
  merchant = openShop()
  await merchant.start()
  t.mock.timers.tick(10_000)
  t.mock.timers.reset()
  await new Promise((resolve) => setTimeout(resolve, 300))
  merchant.stop()
  assert.equal(chain.channels.get(agent.channel)!.withdrawn, UNITS)
})

test('paying keeps a channel from becoming idle', async () => {
  merchant = openShop({ idleMs: 40_000 })
  const agent = customer()
  await pay(agent)
  await later(() => pay(agent))
  const realNow = Date.now
  const now = Date.now() + 45_000
  Date.now = () => now
  try {
    await merchant.watch()
  } finally {
    Date.now = realNow
  }
  assert.equal(chain.channels.get(agent.channel)!.withdrawn, 0n)
})

test('money is collected as soon as enough is owed, and the channel stays open', async () => {
  const events: unknown[] = []
  merchant = openShop({
    collectAt: '0.003',
    onEvent: (event) => (event.type === 'collected' || event.type === 'closed') && events.push([event.type, event.collected]),
  })
  const agent = customer()
  const state = chain.channels.get(agent.channel)!
  await pay(agent)
  await pay(agent)
  await merchant.watch()
  assert.equal(state.withdrawn, 0n)
  for (let i = 0; i < 5; i++) assert.equal((await pay(agent)).paid, true)
  await merchant.watch()
  assert.equal(state.closesAt, undefined)
  const [open] = await merchant.channels()
  assert.equal(toUnits(open!.collected), state.withdrawn)
  assert.ok(toUnits(open!.signed) - state.withdrawn < 3n * UNITS)

  await askToClose(agent)
  assert.equal(state.withdrawn, 7n * UNITS)
  const reported = (events as [string, string][]).reduce((sum, [, collected]) => sum + toUnits(collected), 0n)
  assert.equal(reported, 7n * UNITS, 'every payment is reported once')
})

test('collecting that failed is tried again, also after a restart', async () => {
  merchant = openShop({ collectAt: '0.001' })
  const agent = customer()
  const state = chain.channels.get(agent.channel)!
  chain.failOnLedger = true
  await pay(agent)
  await merchant.watch().catch(() => {})
  assert.equal(state.withdrawn, 0n)
  chain.failOnLedger = false
  merchant = openShop({ collectAt: '0.001' })
  await merchant.start()
  merchant.stop()
  await merchant.watch()
  assert.equal(state.withdrawn, UNITS)
  const sent = chain.sent.length
  await merchant.watch()
  assert.equal(chain.sent.length, sent, 'nothing is owed any more')
})

test('collecting that fails does not send a transaction for every payment', async () => {
  merchant = openShop({ collectAt: '0.001' })
  const agent = customer()
  chain.failOnLedger = true
  const before = chain.sent.length
  for (let i = 0; i < 4; i++) {
    await pay(agent)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  await merchant.watch()
  assert.equal(chain.sent.length, before + 1)
})

test('what was collected before a restart is not reported again', async () => {
  const agent = customer()
  await pay(agent)
  await pay(agent)
  const state = chain.channels.get(agent.channel)!
  const collected: string[] = []
  merchant = openShop({ collectAt: '0.002', onEvent: (event) => event.type === 'collected' && collected.push(event.collected) })
  await merchant.start()
  merchant.stop()
  // The transaction of the process before this one arrives late.
  Object.assign(state, { withdrawn: 2n * UNITS, balance: state.balance - 2n * UNITS })
  await merchant.watch()
  assert.deepEqual(collected, [])
})

test('a channel whose payments were all collected can still be closed', async () => {
  merchant = openShop({ collectAt: '0.001' })
  const agent = customer()
  await pay(agent)
  await merchant.watch()
  const response = await askToClose(agent)
  assert.notEqual(((await response.json()) as { hash: string | null }).hash, null)
  assert.equal(chain.channels.get(agent.channel)!.closesAt, LEDGER)
  assert.equal(chain.channels.get(agent.channel)!.withdrawn, UNITS)
})

test('payments do not wait for the chain', async () => {
  const agent = customer()
  await pay(agent)
  const before = chain.requests
  for (let i = 0; i < 5; i++) assert.equal((await pay(agent)).paid, true)
  assert.equal(chain.requests, before)
})

test('an unreachable chain means no service, not free service', async () => {
  const { channel } = customer()
  chain.online = false
  const result = await ask(channel)
  assert.deepEqual([result.paid, result.status], [false, 503])
  chain.online = true
  assert.equal((await ask(channel)).status, 402)
})

test('only the agent can ask to close its channel', async () => {
  const { key, channel } = customer()
  const close = async (signer: Keypair, timestamp: number, target = channel) => {
    const signature = Buffer.from(signer.sign(closeRequestMessage(channel, timestamp))).toString('hex')
    const body = JSON.stringify({ channel: target, timestamp, signature })
    return (await merchant.handleClose(new Request(URL_, { method: 'POST', body }))).status
  }
  assert.equal(await close(Keypair.random(), Date.now()), 403)
  assert.equal(await close(key, Date.now() - 61_000), 403)
  assert.equal(await close(key, Date.now(), customer().channel), 403)
  assert.equal(await close(key, Date.now(), randomContract()), 404)
  assert.equal((await merchant.handleClose(new Request(URL_, { method: 'POST', body: '{' }))).status, 400)
  // Nothing was signed, so there is nothing to collect and no transaction.
  assert.equal(await close(key, Date.now()), 200)
})

/** Sends one request to a handler from `sell`, with a payment if the customer is given. */
async function buy(handle: (request: Request) => Promise<Response>, agent?: Customer, init: RequestInit = {}) {
  const send = (authorization?: string) => {
    const { headers } = request(agent?.channel, authorization)
    return handle(new Request(URL_, { ...init, headers }))
  }
  const refusal = await send()
  return agent ? send(await agent.client.createCredential(refusal)) : refusal
}

test('selling an answer asks for the money first and gives one answer per payment', async () => {
  let answers = 0
  const handle = merchant.sell(PRICE, () => Response.json({ answer: ++answers }))
  const agent = customer()
  assert.equal((await buy(handle)).status, 402)
  assert.equal(answers, 0, 'no work is done for someone who does not try to pay')
  const response = await buy(handle, agent)
  assert.deepEqual([response.status, await response.json()], [200, { answer: 1 }])
  assert.ok(response.headers.has('Payment-Receipt'))
  assert.equal(await signedTotal(agent.channel), String(UNITS))
  merchant.stop()
})

test('selling does not hand out the answer for a bad payment', async () => {
  // Long enough that no random ID in the refusal can contain it.
  const answer = 'only for those who pay'
  const handle = merchant.sell(PRICE, () => Response.json({ answer }))
  const agent = customer()
  const thief = { ...agent, client: wallet(Keypair.random(), agent.channel) }
  const response = await buy(handle, thief)
  assert.equal(response.status, 402)
  assert.ok(!(await response.text()).includes(answer))
  assert.equal(await signedTotal(agent.channel), undefined)
  merchant.stop()
})

test('an answer that fails costs nothing', async () => {
  const agent = customer()
  const broken = merchant.sell(PRICE, () => Response.json({ error: 'source_unavailable' }, { status: 503 }))
  assert.equal((await buy(broken, agent)).status, 503)
  const crashing = merchant.sell(PRICE, async () => Promise.reject(new Error('Out of stock')))
  await assert.rejects(buy(crashing, agent), /Out of stock/)
  assert.equal(await signedTotal(agent.channel), undefined)
  merchant.stop()
})

test('an answer can read what the agent sent', async () => {
  const handle = merchant.sell(PRICE, async (request) => new Response((await request.text()).toUpperCase()))
  const response = await buy(handle, customer(), { method: 'POST', body: 'hello' })
  assert.equal(await response.text(), 'HELLO')
  merchant.stop()
})

test('a price that makes no sense is noticed when selling starts, not when someone pays', () => {
  assert.throws(() => merchant.sell('free', () => new Response()))
})

test('selling also answers requests to close a channel', async () => {
  const handle = merchant.sell(PRICE, () => new Response('sold'))
  const agent = customer()
  await buy(handle, agent)
  const timestamp = Date.now()
  const signature = Buffer.from(agent.key.sign(closeRequestMessage(agent.channel, timestamp))).toString('hex')
  const body = JSON.stringify({ channel: agent.channel, timestamp, signature })
  const response = await handle(new Request(new URL('/channels/close', URL_), { method: 'POST', body }))
  assert.equal(response.status, 200)
  assert.equal(chain.channels.get(agent.channel)!.withdrawn, UNITS)
  merchant.stop()
})

test('selling starts collecting without being told to', async (t) => {
  const agent = customer()
  await pay(agent)
  chain.channels.get(agent.channel)!.closesAt = LEDGER + 60
  t.mock.timers.enable({ apis: ['setInterval'] })
  merchant = openShop()
  merchant.sell(PRICE, () => new Response())
  await new Promise((resolve) => setTimeout(resolve, 100))
  t.mock.timers.tick(10_000)
  t.mock.timers.reset()
  await new Promise((resolve) => setTimeout(resolve, 300))
  merchant.stop()
  assert.equal(chain.channels.get(agent.channel)!.withdrawn, UNITS)
})

test('without a challenge secret, only the merchant itself can issue payment requests', async () => {
  const agent = customer()
  merchant = openShop({ challengeSecret: undefined })
  const early = await agent.client.createCredential((await ask(agent.channel)).response)
  merchant = openShop({ challengeSecret: undefined })
  assert.equal((await ask(agent.channel, early)).paid, true, 'a payment request is still good after a restart')

  // Everything an outsider knows, or a secret that is used as it is, must not work.
  for (const guess of [shop.publicKey(), shop.secret()]) {
    merchant = openShop({ challengeSecret: guess })
    const forged = await agent.client.createCredential((await ask(agent.channel)).response)
    merchant = openShop({ challengeSecret: undefined })
    assert.equal((await ask(agent.channel, forged)).paid, false)
  }
})
