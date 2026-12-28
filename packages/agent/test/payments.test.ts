/** An agent paying a real `Merchant`, on a chain that lives in memory. */
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { sqliteStore, type Store } from '@nibble/core/store'
import { Merchant, type MerchantOptions } from '@nibble/merchant'
import { Keypair } from '@stellar/stellar-sdk'
import { FakeChain, LEDGER, randomContract } from '../../merchant/test/fake-chain.ts'
import { FakeVault } from '../../merchant/test/fake-vault.ts'
import { BudgetExhaustedError, PaymentRefusedError, connectAgent, type AgentOptions } from '../src/index.ts'

const SHOP = 'https://shop.test'
const QUOTE = `${SHOP}/quote`
const UNITS = 10_000n
const shop = Keypair.random()
const token = randomContract()

const chain = new FakeChain()
const chainFetch = globalThis.fetch
after(() => chain.restore())

let vault: FakeVault
let key: Keypair
let shopStore: Store
let merchant: Merchant
let serve: (request: Request) => Promise<Response>
let requests: Request[]

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init)
  if (!request.url.startsWith(SHOP)) return chainFetch(request)
  requests.push(request.clone())
  if (request.url.endsWith('/channels/close')) return merchant.handleClose(request)
  return serve(request)
}) as typeof fetch

const openShop = (options: Partial<MerchantOptions> = {}) =>
  new Merchant({ secret: shop.secret(), token, store: shopStore, challengeSecret: 'x'.repeat(40), ...options })

async function sell(request: Request): Promise<Response> {
  const payment = await merchant.charge(request, '0.001')
  return payment.paid ? payment.respond(Response.json({ price: '1' })) : payment.response
}

const connect = (options: Partial<AgentOptions> = {}) =>
  connectAgent({ vault: vault.address, secret: key.secret(), maxPrice: '0.001', channelSize: '0.01', ...options })

const channelInUse = () => [...chain.channels].at(-1)!
const signed = async (channel = channelInUse()[0]) =>
  BigInt((await shopStore.get(`stellar:channel:cumulative:${channel}`))?.amount ?? 0)

beforeEach(() => {
  chain.channels.clear()
  chain.contracts.clear()
  chain.sent.length = 0
  chain.online = true
  key = Keypair.random()
  vault = new FakeVault(chain, key.publicKey(), token)
  shopStore = sqliteStore(':memory:')
  merchant = openShop()
  serve = sell
  requests = []
})

test('an agent opens a channel, pays, tops up and gets the rest back', async () => {
  const events: string[] = []
  const agent = connect({ channelSize: '0.003', onEvent: (event) => events.push(event.type) })
  for (let i = 0; i < 5; i++) assert.equal((await agent.fetch(QUOTE)).status, 200)
  assert.deepEqual([agent.spent, await signed()], ['0.005', 5n * UNITS])
  assert.deepEqual(vault.calls, ['open_channel', 'top_up'])
  assert.equal(await agent.close(QUOTE), '0.001')
  assert.equal(vault.credit, 1_000_000n - 5n * UNITS)
  assert.equal(channelInUse()[1].withdrawn, 5n * UNITS)
  const paid = Array(5).fill('paid')
  assert.deepEqual(events.filter((type) => type === 'paid'), paid)
  assert.equal(events.at(-1), 'channel_closed')
})

test('a shop behind a proxy that takes care of https can be paid', async () => {
  // The shop only sees the plain http request that the proxy passes on.
  serve = (request) => sell(new Request(request.url.replace('https:', 'http:'), request))
  const agent = connect()
  assert.equal((await agent.fetch(QUOTE)).status, 200)
  assert.equal(await agent.close(QUOTE), '0.009')
  assert.ok(requests.every(({ url }) => url.startsWith('https:')))
})

test('requests at the same time pay one by one, once each', async () => {
  const agent = connect()
  const responses = await Promise.all(Array.from({ length: 5 }, () => agent.fetch(QUOTE)))
  assert.deepEqual(responses.map((response) => response.status), [200, 200, 200, 200, 200])
  assert.deepEqual([await signed(), agent.spent], [5n * UNITS, '0.005'])
  assert.deepEqual(vault.calls, ['open_channel'])
})

test('a merchant that keeps asking gets one payment, not many', async () => {
  serve = async (request) => {
    const payment = await merchant.charge(request, '0.001')
    if (!payment.paid) return payment.response
    // Keeps the money and asks again, as if nothing had been paid.
    const again = await merchant.charge(new Request(request.url, { headers: { 'X-Channel': payment.channel } }), '0.001')
    return again.paid ? Response.json({}) : again.response
  }
  const agent = connect()
  await assert.rejects(agent.fetch(QUOTE), PaymentRefusedError)
  assert.equal(await signed(), UNITS)
  assert.equal(agent.spent, '0.001', 'money that is signed away counts as spent')
})

test('a merchant that takes the payment and claims an empty channel gets nothing more', async () => {
  let taken = false
  serve = async (request) => {
    if (!taken) {
      const payment = await merchant.charge(request, '0.001')
      if (!payment.paid) return payment.response
      taken = true
    }
    const terms = ((await (await sell(new Request(QUOTE))).json()) as { terms: object }).terms
    return Response.json({ error: 'channel_exhausted', detail: '', terms }, { status: 402 })
  }
  const agent = connect()
  await assert.rejects(agent.fetch(QUOTE), PaymentRefusedError)
  assert.deepEqual([await signed(), agent.spent], [UNITS, '0.001'])
  assert.deepEqual(vault.calls, ['open_channel'])
})

test('the price in the payment request counts, not the advertised one', async () => {
  serve = async (request) => {
    // Asks for a channel with an honest price, then demands more.
    const payment = await merchant.charge(request, request.headers.has('X-Channel') ? '0.002' : '0.001')
    return payment.paid ? payment.respond(Response.json({})) : payment.response
  }
  const agent = connect()
  await assert.rejects(agent.fetch(QUOTE), { name: 'PaymentRefusedError', message: /above this agent's maximum/ })
  assert.deepEqual([await signed(), agent.spent], [0n, '0'])
})

test('an agent only signs for its own channel', async () => {
  const other = chain.add({ token, recipient: shop.publicKey(), key: key.publicKey() })
  serve = async (request) =>
    request.headers.has('X-Channel') ? sell(new Request(QUOTE, { headers: { 'X-Channel': other } })) : sell(request)
  const agent = connect()
  await assert.rejects(agent.fetch(QUOTE), /mismatch/)
  assert.equal(agent.spent, '0')
})

test('a site that is not the merchant cannot spend the budget there', async () => {
  // Passes the real shop's demands on, and would keep what the shop delivers.
  const elsewhere = connect({ merchants: { [SHOP]: Keypair.random().publicKey() } })
  await assert.rejects(elsewhere.fetch(QUOTE), { name: 'PaymentRefusedError', message: /recipient/ })
  const unknown = connect({ merchants: {} })
  await assert.rejects(unknown.fetch(QUOTE), { name: 'PaymentRefusedError', message: /recipient/ })
  assert.deepEqual(vault.calls, [])
  assert.equal((await connect({ merchants: { [SHOP]: shop.publicKey() } }).fetch(QUOTE)).status, 200)
})

test('claiming an empty channel does not move the whole budget into it', async () => {
  serve = async (request) => {
    const { terms } = (await (await sell(new Request(QUOTE))).json()) as { terms: object }
    const error = request.headers.has('X-Channel') ? 'channel_exhausted' : 'channel_required'
    return Response.json({ error, detail: '', terms }, { status: 402 })
  }
  const agent = connect()
  for (let i = 0; i < 5; i++) await assert.rejects(agent.fetch(QUOTE), PaymentRefusedError)
  assert.deepEqual(vault.calls, ['open_channel'])
})

test('payments never follow a redirect', async () => {
  serve = async (request) => {
    assert.equal(request.redirect, 'error')
    return Response.json({})
  }
  await connect().fetch(QUOTE)
  assert.equal(requests.length, 1)
})

test('an agent without budget says so and sends no transaction', async () => {
  const today = BigInt(Math.floor(Date.now() / 86_400_000))
  const cases: [Partial<FakeVault>, RegExp][] = [
    [{ credit: UNITS - 1n }, /yield is left/],
    [{ dailyLimit: 5n * UNITS, day: today, dayFunded: 5n * UNITS }, /daily limit/],
    [{ active: false }, /stopped this agent/],
  ]
  for (const [state, message] of cases) {
    Object.assign(vault, { credit: 1_000_000n, active: true }, state)
    await assert.rejects(connect().fetch(QUOTE), (error) => {
      assert.ok(error instanceof BudgetExhaustedError)
      assert.match(error.message, message)
      return true
    })
  }
  assert.deepEqual(vault.calls, [])
  // Yesterday's spending does not count today.
  Object.assign(vault, { active: true, day: today - 1n })
  assert.equal((await connect().fetch(QUOTE)).status, 200)
})

test('refusals by the vault get a clear error', async () => {
  for (const code of [5, 8, 9, 10, 1000]) {
    vault.refuses = code
    await assert.rejects(connect().fetch(QUOTE), BudgetExhaustedError, `code ${code}`)
  }
  vault.refuses = 7
  await assert.rejects(connect().fetch(QUOTE), { name: 'PaymentRefusedError', message: /not approved this merchant/ })
})

test('an agent that forgot what it signed settles and starts over', async () => {
  assert.equal((await connect().fetch(QUOTE)).status, 200)
  const [first] = channelInUse()
  assert.equal((await connect().fetch(QUOTE)).status, 200)
  const [second] = channelInUse()
  assert.notEqual(second, first)
  assert.equal(chain.channels.get(first)!.withdrawn, UNITS)
  assert.equal(await signed(second), UNITS)
})

test('an agent with a stored memory keeps its channel and can close it after a restart', async () => {
  const store = sqliteStore(':memory:') as AgentOptions['store'] & {}
  assert.equal((await connect({ store }).fetch(QUOTE)).status, 200)
  assert.equal((await connect({ store }).fetch(QUOTE)).status, 200)
  assert.deepEqual([chain.channels.size, await signed()], [1, 2n * UNITS])
  assert.equal(await connect({ store }).close(QUOTE), '0.008')
  await assert.rejects(connect({ store }).close(QUOTE), /No known channel/)
})

test('closing an unknown channel is an error, not a silent success', async () => {
  await assert.rejects(connect().close(QUOTE), /No known channel/)
  await assert.rejects(connect().forceClose(QUOTE), /No known channel/)
})

test('a merchant that lies about closing can still be closed by force', async () => {
  const agent = connect()
  await agent.fetch(QUOTE)
  const honest = merchant.handleClose
  merchant.handleClose = async () => Response.json({ hash: 'ab'.repeat(32) })
  await assert.rejects(agent.close(QUOTE))
  merchant.handleClose = honest
  const [channel, state] = channelInUse()
  assert.equal(await agent.forceClose(QUOTE), channel)
  assert.equal(state.closesAt, LEDGER + 60)
})

test('a channel without payments is closed one-sidedly', async () => {
  const agent = connect({ maxPrice: '0.001' })
  serve = async (request) => {
    const response = await sell(request)
    return request.headers.has('X-Channel') ? new Response('free today') : response
  }
  await agent.fetch(QUOTE)
  assert.equal(await agent.close(QUOTE), '0')
  assert.deepEqual(vault.calls, ['open_channel', 'close_start'])
})

test('after a close that failed, the merchant finishes it and the agent goes on', async () => {
  const agent = connect()
  await agent.fetch(QUOTE)
  const [first] = channelInUse()
  chain.failSends = true
  await assert.rejects(agent.close(QUOTE), PaymentRefusedError)
  assert.deepEqual(await merchant.channels(), [], 'a channel that takes no payments is not listed')
  chain.failSends = false
  // Even a restarted merchant knows that the channel is finished.
  merchant = openShop()
  assert.equal((await agent.fetch(QUOTE)).status, 200)
  assert.equal(chain.channels.get(first)!.withdrawn, UNITS)
  assert.notEqual(channelInUse()[0], first)
  assert.deepEqual([await signed(), agent.spent], [UNITS, '0.002'])
})

test('a merchant retries a failed close without being asked', async () => {
  for (const restart of [false, true]) {
    vault = new FakeVault(chain, key.publicKey(), token)
    const agent = connect()
    await agent.fetch(QUOTE)
    chain.failSends = true
    await assert.rejects(agent.close(QUOTE), PaymentRefusedError)
    chain.failSends = false
    if (restart) {
      merchant = openShop()
      await merchant.start()
      merchant.stop()
    }
    await merchant.watch()
    assert.equal(channelInUse()[1].withdrawn, UNITS, `restart: ${restart}`)
  }
})

test('a merchant collects from idle channels by itself', async () => {
  merchant = openShop({ idleMs: 50 })
  await connect().fetch(QUOTE)
  await merchant.watch()
  assert.equal(channelInUse()[1].withdrawn, 0n, 'still in use')
  await new Promise((resolve) => setTimeout(resolve, 60))
  await merchant.watch()
  assert.equal(channelInUse()[1].withdrawn, UNITS)
})

test('a merchant collects in time when the vault takes a channel back', async () => {
  const byTimer = () => merchant.watch()
  const byRequest = () => merchant.charge(new Request(QUOTE, { headers: { 'X-Channel': channelInUse()[0] } }), '0.001')
  for (const notice of [byTimer, byRequest]) {
    const agent = connect()
    await agent.fetch(QUOTE)
    await agent.forceClose(QUOTE)
    const [, channel] = channelInUse()
    const realNow = Date.now
    const later = Date.now() + 31_000
    Date.now = () => later
    try {
      await notice()
      await new Promise((resolve) => setTimeout(resolve, 100))
    } finally {
      Date.now = realNow
    }
    assert.equal(channel.withdrawn, UNITS)
    vault = new FakeVault(chain, key.publicKey(), token)
  }
})

test('the merchant sends one closing transaction at a time', async () => {
  merchant = openShop({ idleMs: 0 })
  for (let i = 0; i < 3; i++) {
    key = Keypair.random()
    vault = new FakeVault(chain, key.publicKey(), token)
    await connect().fetch(QUOTE)
  }
  await new Promise((resolve) => setTimeout(resolve, 5))
  chain.maxUnconfirmed.clear()
  await merchant.watch()
  assert.equal([...chain.channels.values()].filter((channel) => channel.withdrawn === UNITS).length, 3)
  assert.equal(chain.maxUnconfirmed.get(shop.publicKey()), 1)
})

test('an agent buys from a merchant that uses the short way to sell', async () => {
  merchant = openShop({ challengeSecret: undefined })
  serve = merchant.sell('0.001', () => Response.json({ answer: 42 }))
  const agent = connect({ merchants: { [SHOP]: shop.publicKey() } })
  assert.deepEqual(await (await agent.fetch(QUOTE)).json(), { answer: 42 })
  assert.deepEqual(await (await agent.fetch(QUOTE)).json(), { answer: 42 })
  assert.deepEqual([agent.spent, await signed()], ['0.002', 2n * UNITS])
  assert.equal(await agent.close(QUOTE), '0.008')
  merchant.stop()
})
