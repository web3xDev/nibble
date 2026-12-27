import assert from 'node:assert/strict'
import { test } from 'node:test'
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
