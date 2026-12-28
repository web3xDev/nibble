import assert from 'node:assert/strict'
import { test } from 'node:test'
import { budget } from '../src/landing/budget.ts'

test('the calculator takes the platform share off and rounds requests down', () => {
  // 1,000 at 4% is 40 a year. Nibble keeps 2 of it.
  assert.equal(budget(1_000).perYear.toFixed(2), '38.00')
  assert.equal(budget(1_000).requestsPerDay, 104)
  assert.equal(budget(50_000).requestsPerDay, 5_205)
  assert.equal(budget(0).requestsPerDay, 0)
})
