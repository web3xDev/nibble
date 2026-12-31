import { randomUUID } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connectAgent, type Agent } from '@nibble/agent'
import { findVaultsOf, fromUnits, retry, testnet } from '@nibble/core'
import { sqliteStore } from '@nibble/core/store'
import { Keypair, rpc, StrKey } from '@stellar/stellar-sdk'
import deployment from '../../../deployments/testnet.json' with { type: 'json' }
import { inTurn } from './lock.ts'

const DEFAULT_MAX_PRICE = '0.01'

export type Settings = {
  /** Address of the vault that pays for this agent. Found by itself once the owner has added the agent. */
  vault?: string
  /** Highest price accepted for one request. */
  maxPrice?: string
}

export type Status = {
  /** The owner adds this address to the vault. */
  address: string
  network: string
  vault: string | null
  maxPrice: string
  /** Null until the owner has added the agent. */
  budget: {
    /** What it can pay with right now, including what is set aside with a merchant. */
    available: string
    leftToday: string
    yieldLeft: string
    active: boolean
    /** Accounts that the owner approved. */
    canPay: string[]
  } | null
  /** Vaults that added this agent, when there are more than one to choose from. */
  choices?: string[]
}

export type Purchase = { response: Response; price: string | null }

/** An agent's own account and settings, kept in a folder on its computer. */
export class Wallet {
  readonly #directory: string
  readonly #keypair: Keypair
  readonly #prices = new Map<string, string>()
  #settings: Settings
  #agent: Agent | undefined

  /** With `keyFile`, a .env file, it becomes the agent whose key is in there. */
  constructor(directory: string, keyFile?: string) {
    const given = keyFile === undefined ? undefined : readKey(keyFile)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.#directory = directory
    this.#keypair = Keypair.fromSecret(readOrCreateSecret(join(directory, 'secret'), given?.secret()))
    // Replacing a key would lose the account of the agent that was here first.
    if (given && given.publicKey() !== this.address) {
      throw new Error(`${directory} already belongs to another agent, ${this.address}. Set NIBBLE_HOME to a new folder for this one, and keep it set.`)
    }
    this.#settings = readSettings(join(directory, 'settings.json'))
  }

  get address(): string {
    return this.#keypair.publicKey()
  }

  /** Changes only what is given. */
  configure(changes: Settings): void {
    const given = Object.entries(changes).filter(([, value]) => value !== undefined)
    const settings: Settings = { ...this.#settings, ...Object.fromEntries(given) }
    replaceFile(join(this.#directory, 'settings.json'), JSON.stringify(settings, null, 2))
    this.#settings = settings
    this.#agent = undefined
  }

  async status(): Promise<Status> {
    await this.#prepareAccount()
    let record = await this.#record()
    let choices: string[] = []
    if (!record) {
      choices = await this.#findVaults()
      if (choices.length === 1) {
        this.configure({ vault: choices[0]! })
        record = await this.#record()
      }
    }
    const { vault = null, maxPrice = DEFAULT_MAX_PRICE } = this.#settings
    const status = { address: this.address, network: testnet.id, vault, maxPrice }
    if (!record) return { ...status, budget: null, ...(choices.length > 1 && { choices }) }
    const { credit, dailyRemaining, active, merchants } = record
    const releasable = credit < dailyRemaining ? credit : dailyRemaining
    const available = active ? releasable + (await this.#connect().setAside()) : 0n
    return {
      ...status,
      budget: {
        available: fromUnits(available),
        leftToday: fromUnits(dailyRemaining),
        yieldLeft: fromUnits(credit),
        active,
        canPay: merchants,
      },
    }
  }

  /** Fetches a URL and pays for it when the site asks for that. */
  async fetch(url: string, init: RequestInit): Promise<Purchase> {
    if (!this.#settings.vault) await this.status()
    // Commands that run at the same time share one account and its payments.
    return inTurn(join(this.#directory, 'lock.db'), async () => {
      const response = await this.#connect().fetch(url, init)
      const price = response.headers.has('Payment-Receipt') ? (this.#prices.get(url) ?? null) : null
      return { response, price }
    })
  }

  #connect(): Agent {
    const { vault, maxPrice = DEFAULT_MAX_PRICE } = this.#settings
    if (!vault) throw new Error(`No vault pays for this agent yet. Ask your owner to add ${this.address} in the Nibble app`)
    this.#agent ??= connectAgent({
      vault,
      secret: this.#keypair.secret(),
      maxPrice,
      store: sqliteStore(join(this.#directory, 'payments.db')),
      onEvent: (event) => {
        if (event.type === 'paid') this.#prices.set(event.url, event.price)
      },
    })
    return this.#agent
  }

  /** What the vault knows about this agent, if it was added there. */
  async #record() {
    if (!this.#settings.vault) return undefined
    return (await this.#connect().vault.agents()).find(({ address }) => address === this.address)
  }

  /** Strangers can add this agent to contracts of their own, so only real Nibble vaults count. */
  #findVaults(): Promise<string[]> {
    const { vaultWasmHash, blend, demo } = deployment
    return findVaultsOf(this.address, { wasmHash: vaultWasmHash, strategies: [blend.strategy, demo.strategy] })
  }

  /** The account needs a little XLM for transaction fees. On testnet that is free. */
  async #prepareAccount(): Promise<void> {
    const server = new rpc.Server(testnet.rpcUrl)
    const missing = await retry(() =>
      server.getAccount(this.address).then(
        () => false,
        (error: Error) => {
          if (/not found/i.test(error.message)) return true
          throw error
        },
      ),
    )
    if (missing) await retry(() => server.fundAddress(this.address))
  }
}

/** The errors never repeat what is in the file. */
function readKey(file: string): Keypair {
  const line = readFileSync(file, 'utf8').match(/^\s*(?:export\s+)?AGENT_SECRET\s*=\s*(["']?)(\S*?)\1\s*$/m)
  if (!line) throw new Error(`${file} has no line AGENT_SECRET=S...`)
  if (!StrKey.isValidEd25519SecretSeed(line[2]!)) throw new Error(`AGENT_SECRET in ${file} is not a Stellar secret key`)
  return Keypair.fromSecret(line[2]!)
}

/** Two agents that start at the same time end up with the same key. */
function readOrCreateSecret(path: string, secret = Keypair.random().secret()): string {
  const draft = `${path}.${randomUUID()}`
  writeFileSync(draft, secret, { mode: 0o600 })
  try {
    linkSync(draft, path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  } finally {
    rmSync(draft)
  }
  return readFileSync(path, 'utf8').trim()
}

function readSettings(path: string): Settings {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Settings
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }
}

/** A crash halfway leaves the old file in place. */
function replaceFile(path: string, content: string): void {
  const draft = `${path}.${randomUUID()}`
  writeFileSync(draft, content, { mode: 0o600 })
  renameSync(draft, path)
}
