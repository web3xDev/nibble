import { Keypair, StrKey } from '@stellar/stellar-sdk'
import { readFileSync } from 'node:fs'

/** The agent's key from a .env file. The errors never repeat what is in the file. */
export function readKey(file: string): Keypair {
  const line = readFileSync(file, 'utf8').match(/^\s*(?:export\s+)?AGENT_SECRET\s*=\s*(["']?)(\S*?)\1\s*$/m)
  if (!line) throw new Error(`${file} has no line AGENT_SECRET=S...`)
  return keyFrom(line[2]!, file)
}

export function keyFrom(secret: string, place: string): Keypair {
  if (!StrKey.isValidEd25519SecretSeed(secret)) throw new Error(`AGENT_SECRET in ${place} is not a Stellar secret key`)
  return Keypair.fromSecret(secret)
}
