import assert from 'node:assert/strict'
import { test } from 'node:test'
import { waitingPayments } from '../src/panel/demo.ts'

const channel = (key: string, signed: string, collected = '0') => ({ channel: `C${key}${signed}`, key, signed, collected })

test('waiting payments are counted per agent, over all of its channels', () => {
  const channels = [channel('A', '0.016'), channel('B', '0.029', '0.025'), channel('A', '0.002')]
  assert.equal(waitingPayments(channels, 'A', '0.001'), 18)
  assert.equal(waitingPayments(channels, 'B', '0.001'), 4)
  assert.equal(waitingPayments(channels, 'C', '0.001'), 0)
})
