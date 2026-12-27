import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { sqliteStore } from '@nibble/core/store'
import { Keypair } from '@stellar/stellar-sdk'
import { randomContract } from '../../../packages/merchant/test/fake-chain.ts'
import { createPriceService } from '../src/index.ts'

const realFetch = globalThis.fetch
after(() => void (globalThis.fetch = realFetch))
let coinbase: () => Response
globalThis.fetch = (async () => coinbase()) as typeof fetch

const { app } = createPriceService({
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
