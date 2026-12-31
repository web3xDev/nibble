import { Agent, type AgentOptions } from '@nibble/agent'
import { sqliteStore } from '@nibble/core/store'
import { existsSync } from 'node:fs'
import { keyFrom, readKey } from './key.ts'

/** Most to pay for one request, in USDC, until someone decides otherwise. */
export const DEFAULT_MAX_PRICE = '0.01'

export type ConnectOptions = Omit<AgentOptions, 'secret' | 'maxPrice'> & {
  /** Secret key of the agent's account. Without it, AGENT_SECRET from the environment or from `.env` in this folder. */
  secret?: string
  /** Highest price accepted for one request, in USDC. '0.01' unless set. */
  maxPrice?: string
}

/** Connects an agent to the vault that pays for it. Everything but the vault has a default. */
export function connectAgent({ secret, maxPrice, store, ...options }: ConnectOptions): Agent {
  return new Agent({
    ...options,
    secret: secret ?? findSecret(),
    maxPrice: maxPrice ?? DEFAULT_MAX_PRICE,
    // Without a file, a restart would leave behind what is set aside with a merchant.
    store: store ?? sqliteStore('nibble.db'),
  })
}

function findSecret(): string {
  const { AGENT_SECRET } = process.env
  if (AGENT_SECRET) return keyFrom(AGENT_SECRET, 'the environment').secret()
  if (existsSync('.env')) return readKey('.env').secret()
  throw new Error('AGENT_SECRET is missing. Put AGENT_SECRET=S... in a file named .env in this folder')
}
