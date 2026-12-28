import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ago, fineMoney, money, nearLimit, parseAmount, requests, statusOf, usedPercent } from '../src/panel/format.ts'

test('money never shows more than there is', () => {
  assert.equal(money(500_000_000_000n), '50,000.00')
  assert.equal(money(184_399_999n), '18.43')
  assert.equal(money(99_999n), '0.00')
  assert.equal(money(0n), '0.00')
})

test('typed amounts are read exactly or refused', () => {
  assert.equal(parseAmount('1,000'), 10_000_000_000n)
  assert.equal(parseAmount(' 0.0000001 '), 1n)
  assert.equal(parseAmount('1234567.5'), 12_345_675_000_000n)
  // "1,5" may mean one and a half: refuse rather than deposit 15.
  for (const text of ['', '0', '-1', '1,5', '1.2.3', '1e5', '0.00000001', '10,00', 'abc', '１']) {
    assert.equal(parseAmount(text), null, text)
  }
})

test('requests are whole and rounded down', () => {
  assert.equal(requests(184_399_999n, '0.001'), '18,439')
  assert.equal(requests(9_999n, '0.001'), '0')
})

test('the warning starts at 80% of the daily limit and skips stopped agents', () => {
  const agent = (dailyRemaining: bigint, active = true) => ({ active, dailyLimit: 1_000n, dailyRemaining })
  assert.equal(usedPercent(agent(160n)), 84)
  assert.equal(nearLimit(agent(201n)), false)
  assert.equal(nearLimit(agent(200n)), true)
  assert.equal(nearLimit(agent(0n)), true)
  assert.equal(nearLimit(agent(0n, false)), false)
  assert.equal(usedPercent({ active: true, dailyLimit: 0n, dailyRemaining: 0n }), 100)
})

test('times read naturally, also when clocks differ', () => {
  assert.equal(ago(5_000, 1_000), 'just now')
  assert.equal(ago(0, 45_000), '45 s ago')
  assert.equal(ago(0, 125_000), '2 min ago')
  assert.equal(ago(0, 7_300_000), '2 h ago')
})

test('an agent sleeps when it is stopped or done, but not while it still pays', () => {
  const now = 1_000_000
  const spent = { active: true, dailyLimit: 100n, dailyRemaining: 0n }
  const hungry = { ...spent, dailyRemaining: 1n }
  assert.equal(statusOf(hungry, false, undefined, now), 'awake')
  assert.equal(statusOf(spent, false, undefined, now), 'done')
  assert.equal(statusOf(spent, false, now - 59_999, now), 'awake')
  assert.equal(statusOf(spent, false, now - 60_000, now), 'done')
  assert.equal(statusOf({ ...hungry, active: false }, false, now, now), 'stopped')
  assert.equal(statusOf(hungry, true, now, now), 'stopped')
})

test('small yield shows four decimals and is never rounded up', () => {
  assert.equal(fineMoney(0n), '0.0000')
  assert.equal(fineMoney(5_471n), '0.0005')
  assert.equal(fineMoney(999_999_999n), '99.9999')
  assert.equal(fineMoney(1_000_000_000n), '100.00')
})
