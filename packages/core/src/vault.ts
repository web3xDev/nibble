import { StrKey } from '@stellar/stellar-sdk'
import { arg, read, readInstance, recentEvents, send, testnet, type Network, type Sent, type Signer } from './network.ts'

/** Error numbers of the vault contract. */
export const VaultErrorCode = {
  AgentNotFound: 3,
  AgentNotActive: 5,
  MerchantNotAllowed: 7,
  InsufficientCredit: 8,
  DailyLimitExceeded: 9,
  PrincipalProtected: 10,
  ChannelExists: 11,
  ChannelNotFound: 12,
  ChannelClosing: 13,
  ChannelStillOpen: 14,
  Paused: 1000,
} as const

export type VaultState = {
  principal: bigint
  cash: bigint
  unallocated: bigint
  feeCredit: bigint
  totalYield: bigint
}

export type VaultConfig = { token: string; strategy: string; platform: string; feeBps: number; refundWait: number }

export type AgentRules = {
  /** Share of the yield in basis points. 10,000 is all of it. */
  weightBps: number
  /** Most the agent can move into channels per UTC day. */
  dailyLimit: bigint
  /** The only addresses the agent can pay. */
  merchants: string[]
  active: boolean
}

export type AgentRecord = AgentRules & {
  address: string
  credit: bigint
  dailyRemaining: bigint
  openChannels: number
}

type RawConfig = { token: string; strategy: string; platform: string; fee_bps: number; refund_wait: number }

type RawAgent = {
  weight_bps: number
  credit: bigint
  daily_limit: bigint
  day: bigint
  day_funded: bigint
  active: boolean
  merchants: string[]
  open_channels: number
}

const SECONDS_PER_DAY = 86_400

function randomSalt() {
  return arg.bytes(crypto.getRandomValues(new Uint8Array(32)))
}

/** Creates a vault owned by the signer and returns its address. */
export async function createVault(options: {
  factory: string
  token: string
  strategy: string
  signer: Signer
  /** Ledgers (about 5 seconds each) a merchant has to collect after a one-sided close. */
  refundWait?: number
  network?: Network
}): Promise<Sent<string>> {
  const { factory, token, strategy, signer, refundWait = 60, network = testnet } = options
  const args = [arg.address(signer.address), randomSalt(), arg.address(token), arg.address(strategy), arg.u32(refundWait)]
  return send<string>(network, signer, factory, 'create_vault', args)
}

/**
 * Vaults that added an agent in about the last week and still have it, newest
 * first. Anyone can deploy a contract that claims to be a vault, so only the
 * given code with one of the given strategies counts.
 */
export async function findVaultsOf(
  agent: string,
  options: { wasmHash: string; strategies: string[]; network?: Network },
): Promise<string[]> {
  const { wasmHash, strategies, network = testnet } = options
  const events = await recentEvents(network, 'agent_updated', arg.address(agent))
  const contracts = [...new Set(events.map(({ contractId }) => String(contractId)))]
  const checked = await Promise.all(
    contracts.map(async (address) => {
      if ((await readInstance(network, address))?.wasmHash !== wasmHash) return false
      const vault = new Vault(address, { network })
      if (!strategies.includes((await vault.config()).strategy)) return false
      return (await vault.agents()).some((record) => record.address === agent)
    }),
  )
  return contracts.filter((_, i) => checked[i])
}

/** A Nibble vault. Reading needs no signer; every other call does. */
export class Vault {
  readonly address: string
  readonly network: Network
  readonly #signer: Signer | undefined

  constructor(address: string, options: { signer?: Signer; network?: Network } = {}) {
    this.address = address
    this.network = options.network ?? testnet
    this.#signer = options.signer
  }

  // ---- Reads ----

  async config(): Promise<VaultConfig> {
    const raw = await this.#read<RawConfig>('get_config')
    const { token, strategy, platform, fee_bps: feeBps, refund_wait: refundWait } = raw
    return { token, strategy, platform, feeBps, refundWait }
  }

  async state(): Promise<VaultState> {
    const raw = await this.#read<Record<string, bigint>>('get_state')
    return {
      principal: raw.principal!,
      cash: raw.cash!,
      unallocated: raw.unallocated!,
      feeCredit: raw.fee_credit!,
      totalYield: raw.total_yield!,
    }
  }

  async agents(): Promise<AgentRecord[]> {
    const raw = await this.#read<Record<string, RawAgent>>('get_agents')
    const today = BigInt(Math.floor(Date.now() / 1000 / SECONDS_PER_DAY))
    return Object.entries(raw).map(([address, agent]) => {
      const left = agent.day === today ? agent.daily_limit - agent.day_funded : agent.daily_limit
      return {
        address,
        weightBps: agent.weight_bps,
        dailyLimit: agent.daily_limit,
        merchants: agent.merchants,
        active: agent.active,
        credit: agent.credit,
        dailyRemaining: left > 0n ? left : 0n,
        openChannels: agent.open_channels,
      }
    })
  }

  async owner(): Promise<string> {
    return this.#read('get_owner')
  }

  async paused(): Promise<boolean> {
    return this.#read('is_paused')
  }

  /** The open channel between an agent and a merchant, if there is one. */
  async findChannel(agent: string, merchant: string): Promise<string | undefined> {
    return (await this.#read<string | null>('find_channel', [arg.address(agent), arg.address(merchant)])) ?? undefined
  }

  // ---- Owner ----

  deposit(amount: bigint) {
    return this.#send<void>('deposit', [arg.i128(amount)])
  }

  withdraw(amount: bigint) {
    return this.#send<bigint>('withdraw', [arg.i128(amount)])
  }

  claimUnallocated(amount: bigint) {
    return this.#send<void>('claim_unallocated', [arg.i128(amount)])
  }

  addAgent(agent: string, rules: Omit<AgentRules, 'active'>) {
    return this.#send<void>('add_agent', [
      arg.address(agent),
      // The agent's account key also signs its channel payments.
      arg.bytes(StrKey.decodeEd25519PublicKey(agent)),
      arg.u32(rules.weightBps),
      arg.i128(rules.dailyLimit),
      arg.addresses(rules.merchants),
    ])
  }

  updateAgent(agent: string, rules: AgentRules) {
    return this.#send<void>('update_agent', [
      arg.address(agent),
      arg.u32(rules.weightBps),
      arg.i128(rules.dailyLimit),
      arg.addresses(rules.merchants),
      arg.bool(rules.active),
    ])
  }

  removeAgent(agent: string) {
    return this.#send<void>('remove_agent', [arg.address(agent)])
  }

  /** Stops new spending by all agents. Withdrawals keep working. */
  pause() {
    return this.#send<void>('pause')
  }

  unpause() {
    return this.#send<void>('unpause')
  }

  // ---- Agent ----

  openChannel(agent: string, merchant: string, amount: bigint) {
    return this.#send<string>('open_channel', [
      arg.address(agent),
      arg.address(merchant),
      arg.i128(amount),
      randomSalt(),
    ])
  }

  topUp(channel: string, amount: bigint) {
    return this.#send<void>('top_up', [arg.address(channel), arg.i128(amount)])
  }

  /** Starts a one-sided close. The merchant can still collect until it takes effect. */
  startClose(channel: string) {
    return this.#send<void>('close_start', [arg.address(this.#requireSigner().address), arg.address(channel)])
  }

  // ---- Anyone ----

  /** Returns what is left in a closed channel to its agent's credit. */
  reconcile(channel: string) {
    return this.#send<bigint>('reconcile', [arg.address(channel)])
  }

  claimFee() {
    return this.#send<bigint>('claim_fee')
  }

  #requireSigner(): Signer {
    if (!this.#signer) throw new Error('This vault was opened without a signer, so it is read-only')
    return this.#signer
  }

  #read<T>(method: string, args: Parameters<typeof read>[3] = []) {
    return read<T>(this.network, this.address, method, args)
  }

  async #send<T>(method: string, args: Parameters<typeof read>[3] = []) {
    return send<T>(this.network, this.#requireSigner(), this.address, method, args)
  }
}
