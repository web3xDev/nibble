/** What `connectAgent` fills in when only the vault is given. */
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { sqliteStore } from '@nibble/core/store'
import { Keypair } from '@stellar/stellar-sdk'
import { randomContract } from '../../merchant/test/fake-chain.ts'
import { connectAgent } from '../src/connect.ts'

const vault = randomContract()
const home = process.cwd()
let directory: string
beforeEach(() => {
  delete process.env.AGENT_SECRET
  directory = mkdtempSync(join(tmpdir(), 'nibble-'))
  process.chdir(directory)
})
afterEach(() => {
  delete process.env.AGENT_SECRET
  process.chdir(home)
  rmSync(directory, { recursive: true })
})

test('the key comes from the code, then the environment, then the .env file', () => {
  const [code, environment, file] = [Keypair.random(), Keypair.random(), Keypair.random()]
  writeFileSync('.env', `AGENT_SECRET=${file.secret()}\n`)
  assert.equal(connectAgent({ vault }).address, file.publicKey())
  process.env.AGENT_SECRET = environment.secret()
  assert.equal(connectAgent({ vault }).address, environment.publicKey())
  assert.equal(connectAgent({ vault, secret: code.secret() }).address, code.publicKey())
})

test('without a key, or with a wrong one, the error says what to do and repeats no key', () => {
  assert.throws(() => connectAgent({ vault }), /AGENT_SECRET is missing.*\.env/)
  const wrong = `${Keypair.random().secret().slice(0, -1)}!`
  process.env.AGENT_SECRET = wrong
  assert.throws(() => connectAgent({ vault }), (error: Error) => /not a Stellar secret key/.test(error.message) && !error.message.includes(wrong))
  delete process.env.AGENT_SECRET
  writeFileSync('.env', 'OTHER=1')
  assert.throws(() => connectAgent({ vault }), /no line AGENT_SECRET/)
  assert.ok(!existsSync('nibble.db'), 'nothing is created on the way')
})

test('payments are remembered in a file, unless the code brings its own store', () => {
  const secret = Keypair.random().secret()
  connectAgent({ vault, secret, store: sqliteStore(':memory:') })
  assert.ok(!existsSync('nibble.db'))
  connectAgent({ vault, secret })
  assert.ok(existsSync('nibble.db'))
})
