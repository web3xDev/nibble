import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { sqliteStore } from '@nibble/core/store'
import { Keypair } from '@stellar/stellar-sdk'
import { randomContract } from '../../../packages/merchant/test/fake-chain.ts'
import { createPriceService, settlementOf } from '../src/index.ts'

const realFetch = globalThis.fetch
after(() => void (globalThis.fetch = realFetch))
let coinbase: () => Response
globalThis.fetch = (async () => coinbase()) as typeof fetch

const { app, merchant } = createPriceService({
  secret: Keypair.random().secret(),
  token: randomContract(),
  store: sqliteStore(':memory:'),
  challengeSecret: 'x'.repeat(40),
})

test('nobody is asked to pay when there is no price', async () => {
  coinbase = () => new Response('down', { status: 500 })
  assert.equal((await app.request('/v1/prices/BTC-USD')).status, 503)
  assert.equal((await app.request('/v1/prices/DOGE-USD')).status, 404)
})

test('a price is only given for a payment', async () => {
  coinbase = () => Response.json({ data: { amount: '123.45' } })
  const response = await app.request('/v1/prices/ETH-USD')
  assert.equal(response.status, 402)
  assert.doesNotMatch(await response.text(), /123\.45/)
})

test('the live feed names the agent and what it bought, also to someone who joins later', async () => {
  coinbase = () => Response.json({ data: { amount: '123.45' } })
  const payer = Keypair.random().publicKey()
  const charge = merchant.charge
  merchant.charge = async () => ({ paid: true, channel: randomContract(), payer, respond: (response) => response })
  const before = Date.now()
  await app.request('/v1/prices/XLM-USD')
  merchant.charge = charge

  const reader = (await app.request('/events')).body!.getReader()
  const text = new TextDecoder().decode((await reader.read()).value)
  await reader.cancel()
  assert.match(text, /^event: sale$/m)
  const sale = JSON.parse(/^data: (.*)$/m.exec(text)![1]!)
  assert.ok(sale.at >= before && sale.at <= Date.now())
  assert.deepEqual({ ...sale, at: 0 }, { type: 'sale', id: 1, agent: payer, item: 'XLM-USD', price: '0.001', at: 0 })
})

test('a refused payment does not reach the live feed', async () => {
  coinbase = () => Response.json({ data: { amount: '123.45' } })
  const read = async () => {
    const reader = (await app.request('/events')).body!.getReader()
    const text = new TextDecoder().decode((await reader.read()).value)
    await reader.cancel()
    return text
  }
  const before = await read()
  assert.equal((await app.request('/v1/prices/ETH-USD')).status, 402)
  assert.equal(await read(), before)
})

test('a settlement counts the payments that one transaction collected', () => {
  const closed = { type: 'closed', channel: 'C', key: 'G', collected: '0.025', hash: 'abc' } as const
  assert.deepEqual(settlementOf(closed, 7), { type: 'settled', agent: 'G', collected: '0.025', payments: 25, hash: 'abc', at: 7 })
  assert.equal(settlementOf({ ...closed, type: 'collected' }, 7)?.payments, 25)
  assert.equal(settlementOf({ ...closed, collected: '0' }, 7), null)
  // Without a transaction of ours there is nothing to show.
  assert.equal(settlementOf({ ...closed, hash: null }, 7), null)
  assert.equal(settlementOf({ type: 'paid', channel: 'C', key: 'G', amount: '0.001', total: '0.001' }, 7), null)
})

test('the live feed still names earlier settlements after a restart', async () => {
  const store = sqliteStore(':memory:')
  const settlement = settlementOf({ type: 'closed', channel: 'C', key: 'G', collected: '0.003', hash: 'abc' }, 7)
  await store.put('nibble:prices:settlements', [settlement])
  const restarted = createPriceService({ secret: Keypair.random().secret(), token: randomContract(), store, challengeSecret: 'x'.repeat(40) })
  const reader = (await restarted.app.request('/events')).body!.getReader()
  const text = new TextDecoder().decode((await reader.read()).value)
  await reader.cancel()
  assert.match(text, /^event: settled$/m)
  assert.deepEqual(JSON.parse(/^data: (.*)$/m.exec(text)![1]!), settlement)
})
