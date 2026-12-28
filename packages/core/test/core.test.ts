import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Account, Contract, Keypair, SorobanDataBuilder, TransactionBuilder, rpc } from '@stellar/stellar-sdk'
import { RENT_RESERVE, prepare, testnet } from '../src/network.ts'
import { sqliteStore } from '../src/store.ts'
import { fromUnits, toUnits } from '../src/units.ts'

test('amounts convert exactly in both directions', () => {
  for (const [text, units] of [['0', 0n], ['1', 10_000_000n], ['0.0000001', 1n], ['50000.25', 500_002_500_000n]] as const) {
    assert.equal(toUnits(text), units)
    assert.equal(fromUnits(units), text)
  }
  assert.equal(fromUnits(-15_000_000n), '-1.5')
})

test('unclear amounts are errors, not guesses', () => {
  for (const text of ['', '-1', '1e3', '.5', '1.', '0.00000001', '1,5', ' 1', 'NaN']) {
    assert.throws(() => toUnits(text), { message: /Invalid amount/ })
  }
})

test('a failed update leaves the store unchanged', async () => {
  const store = sqliteStore(':memory:')
  await store.put('key', { count: 1 })
  await assert.rejects(
    store.update('key', () => {
      throw new Error('stop')
    }),
  )
  const result = await store.update('key', (value) => ({ op: 'set', value: { count: value.count + 1 }, result: 'done' }))
  assert.deepEqual([result, await store.get('key')], ['done', { count: 2 }])
  await store.delete('key')
  assert.equal(await store.get('key'), null)
})

test('a call sets more aside than simulated, so that rent falling due cannot fail it', () => {
  const draft = new TransactionBuilder(new Account(Keypair.random().publicKey(), '0'), { fee: '100', networkPassphrase: testnet.passphrase })
    .addOperation(new Contract('CCBWH4EGTPHOU362S4RI4IYTHVNSUTMVR5KLM7MYSDQ5MCLVYL5QCQXV').call('name'))
    .setTimeout(60)
    .build()
  const simulation = { _parsed: true, id: '1', latestLedger: 1, events: [], result: { auth: [] }, minResourceFee: '20014', transactionData: new SorobanDataBuilder().setResourceFee('20014') }
  const prepared = prepare(draft, simulation as unknown as rpc.Api.SimulateTransactionSuccessResponse)
  assert.equal(BigInt(prepared.fee), 100n + 20_014n + RENT_RESERVE)
  // The network only spends what is declared inside the transaction, not just offered as its fee.
  const { ext } = (prepared.toEnvelope() as any).value.tx
  assert.equal(BigInt(ext.value.resourceFee), 20_014n + RENT_RESERVE)
})
