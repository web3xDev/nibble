import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk'
import { LEDGER, contractError, randomContract, type FakeChain } from './fake-chain.ts'

const i128 = (value: bigint) => nativeToScVal(value, { type: 'i128' })
const u32 = (value: number) => nativeToScVal(value, { type: 'u32' })
const nothing = nativeToScVal(null)

const record = (fields: Record<string, unknown>) =>
  xdr.ScVal.scvMap(
    Object.entries(fields).map(
      ([name, val]) =>
        new xdr.ScMapEntry({
          key: nativeToScVal(name, { type: 'symbol' }),
          val: val instanceof xdr.ScVal ? (val as xdr.ScVal) : nativeToScVal(val),
        }),
    ),
  )

/** The part of the vault contract that agents use, for one agent. */
export class FakeVault {
  readonly address = randomContract()
  readonly agent: string
  readonly #chain: FakeChain
  readonly #open = new Map<string, string>()
  credit = 1_000_000n
  dailyLimit = 1_000_000n
  day = 0n
  dayFunded = 0n
  active = true
  strategy = randomContract()
  merchants: string[] = []
  /** When set, the vault answers every spend with this error. */
  refuses: number | undefined

  constructor(chain: FakeChain, agent: string, token: string) {
    this.agent = agent
    this.#chain = chain
    chain.contracts.set(this.address, {
      get_agents: () => this.#agents(),
      get_config: () => record({ token: Address.fromString(token), strategy: Address.fromString(this.strategy), platform: Address.fromString(agent), fee_bps: 500, refund_wait: 60 }),
      find_channel: ([who, merchant]) => {
        const channel = who === agent ? this.#open.get(merchant) : undefined
        return channel ? Address.fromString(channel).toScVal() : nothing
      },
      open_channel: ([, merchant, amount], { commit }) => {
        this.#spend(amount, commit)
        const channel = commit
          ? chain.add({ token, recipient: merchant, key: agent, funder: this.address, balance: amount })
          : randomContract()
        if (commit) this.#open.set(merchant, channel)
        return Address.fromString(channel).toScVal()
      },
      top_up: ([channel, amount], { commit }) => {
        this.#spend(amount, commit)
        if (commit) chain.channels.get(channel)!.balance += amount
        return nothing
      },
      close_start: ([, channel], { commit }) => {
        if (commit) chain.channels.get(channel)!.closesAt = LEDGER + 60
        return nothing
      },
      reconcile: ([address], { commit }) => {
        const channel = chain.channels.get(address)!
        if (channel.closesAt === undefined || channel.closesAt > LEDGER) throw contractError(14)
        const returned = channel.balance
        if (commit) {
          this.credit += returned
          channel.balance = 0n
          this.#open.delete(channel.recipient)
        }
        return i128(returned)
      },
    })
  }

  /** The names of the transactions sent to the vault, in order. */
  get calls(): string[] {
    return this.#chain.sent.filter((call) => call.contract === this.address).map((call) => call.method)
  }

  #spend(amount: bigint, commit: boolean): void {
    if (this.refuses !== undefined) throw contractError(this.refuses)
    if (amount > this.credit) throw contractError(8)
    if (commit) this.credit -= amount
  }

  #agents(): xdr.ScVal {
    const fields = {
      active: this.active,
      credit: i128(this.credit),
      daily_limit: i128(this.dailyLimit),
      day: nativeToScVal(this.day, { type: 'u64' }),
      day_funded: i128(this.dayFunded),
      merchants: xdr.ScVal.scvVec(this.merchants.map((merchant) => Address.fromString(merchant).toScVal())),
      open_channels: u32(this.#open.size),
      weight_bps: u32(10_000),
    }
    const key = Address.fromString(this.agent).toScVal()
    return xdr.ScVal.scvMap([new xdr.ScMapEntry({ key, val: record(fields) })])
  }
}
