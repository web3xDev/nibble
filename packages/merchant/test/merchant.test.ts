/** Each test is something a dishonest or unlucky customer could do to a merchant. */
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { closeRequestMessage } from '@nibble/core'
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
