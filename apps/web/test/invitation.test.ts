import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Keypair } from '@stellar/stellar-sdk'
import { readInvitation } from '../src/panel/invitation.ts'

const address = Keypair.random().publicKey()

test('a link can ask to add an agent, with a name', () => {
  assert.deepEqual(readInvitation(`?agent=${address}&name=Claude`), { address, name: 'Claude' })
  assert.deepEqual(readInvitation(`?agent=${address}`), { address, name: '' })
  assert.equal(readInvitation(`?agent=${address}&name=${'x'.repeat(99)}`)!.name.length, 24)
})

test('anything but the address of an account is ignored', () => {
  const wrong = ['', '?agent=', '?name=Claude', `?agent=${address.slice(1)}`, `?agent=${Keypair.random().secret()}`]
  for (const search of wrong) assert.equal(readInvitation(search), null)
})
