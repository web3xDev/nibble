/** What a dishonest merchant could try. All of it must fail before anything is signed or sent. */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { StrKey, Keypair } from '@stellar/stellar-sdk'
import { PaymentRefusedError, connectAgent } from '../src/index.ts'

const SHOP = 'https://shop.test'
const realFetch = globalThis.fetch
const contract = StrKey.encodeContract(Keypair.random().rawPublicKey() as Buffer)
let hosts: string[]
let answer: () => Response

beforeEach(() => {
  hosts = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    hosts.push(new URL(new Request(input, init).url).host)
    return answer()
  }) as typeof fetch
})
afterEach(() => void (globalThis.fetch = realFetch))

const agent = () => connectAgent({ vault: contract, secret: Keypair.random().secret(), maxPrice: '0.001' })

function refusal(terms: object) {
  const honest = {
    recipient: Keypair.random().publicKey(),
    token: contract,
    network: 'stellar:testnet',
    price: '0.001',
    closeUrl: `${SHOP}/channels/close`,
  }
  return () => Response.json({ error: 'channel_required', detail: '', terms: { ...honest, ...terms } }, { status: 402 })
}

test('unacceptable terms are refused before touching the vault', async () => {
  const cases = [
    { terms: { price: '0.0010001' }, reason: /above this agent's maximum/ },
    { terms: { price: '1000000' }, reason: /above this agent's maximum/ },
    { terms: { network: 'stellar:pubnet' }, reason: /Wrong network/ },
    { terms: { closeUrl: 'https://evil.test/close' }, reason: /another site/ },
    { terms: { closeUrl: '//evil.test/close' }, reason: /another site/ },
  ]
  for (const { terms, reason } of cases) {
    answer = refusal(terms)
    await assert.rejects(agent().fetch(`${SHOP}/quote`), (error) => {
      assert.ok(error instanceof PaymentRefusedError)
      assert.match(error.message, reason)
      return true
    })
  }
  assert.deepEqual([...new Set(hosts)], ['shop.test'])
})

test('free responses and ordinary errors pass through', async () => {
  for (const status of [200, 404, 500]) {
    answer = () => new Response('body', { status })
    assert.equal((await agent().fetch(`${SHOP}/quote`)).status, status)
  }
  // A 402 from a server that speaks some other protocol.
  answer = () => new Response('pay me', { status: 402 })
  assert.equal(await (await agent().fetch(`${SHOP}/quote`)).text(), 'pay me')
})

test('one failed request does not block the next', async () => {
  const client = agent()
  answer = refusal({ price: '5' })
  await assert.rejects(client.fetch(`${SHOP}/quote`))
  answer = () => new Response('ok')
  assert.equal(await (await client.fetch(`${SHOP}/quote`)).text(), 'ok')
})
