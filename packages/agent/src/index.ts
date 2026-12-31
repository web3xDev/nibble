import {
  ContractError,
  Vault,
  VaultErrorCode,
  closeRequestMessage,
  fromUnits,
  keypairSigner,
  readChannel,
  testnet,
  toUnits,
} from '@nibble/core'
import type { AgentRecord, Network } from '@nibble/core'
import type { PaymentTerms, RefusalCode } from '@nibble/merchant'
import { Mppx, stellar } from '@stellar/mpp/channel/client'
import { Keypair } from '@stellar/stellar-sdk'
import { Challenge, Store as MppStore } from 'mppx'

/** Paying can take a few steps: open a channel, top it up, sign. */
const MAX_STEPS = 8

export type AgentOptions = {
  /** Address of the vault that pays for this agent. */
  vault: string
  /** Secret key of the agent's account. It needs a little XLM for fees. */
  secret: string
  /** Highest price accepted for one request. */
  maxPrice: string
  /**
   * The account each site is paid at, as `{ 'https://shop.example': 'G...' }`.
   * Any other site is refused. Without this, the vault still pays approved
   * merchants only, but a dishonest site can pose as one of them.
   */
  merchants?: Record<string, string>
  /** Yield moved into a channel at a time. Smaller amounts leave less waiting there. */
  channelSize?: string
  /** Remembers channels and signed totals. Use `sqliteStore` so a restart can keep using them. */
  store?: Parameters<typeof stellar.channel>[0]['store']
  network?: Network
  onEvent?: (event: AgentEvent) => void
}

export type AgentEvent =
  | { type: 'channel_opened'; channel: string; merchant: string; amount: string; hash: string }
  | { type: 'channel_topped_up'; channel: string; amount: string; hash: string }
  | { type: 'channel_closed'; channel: string; returned: string; hash: string }
  | { type: 'paid'; channel: string; url: string; price: string; spent: string }

/** The agent has no yield left to spend, now or until its daily limit renews. */
export class BudgetExhaustedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BudgetExhaustedError'
  }
}

/** The merchant asked for something the agent refuses, or refused the agent. */
export class PaymentRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaymentRefusedError'
  }
}

type Connection = {
  channel: string
  terms: PaymentTerms
  sign: (response: Response) => Promise<string>
}

type Refusal = { error: RefusalCode; detail: string; terms: PaymentTerms }

export function connectAgent(options: AgentOptions): Agent {
  return new Agent(options)
}

/** Pays for HTTP requests out of a vault's yield. */
export class Agent {
  readonly address: string
  readonly vault: Vault
  readonly #options: AgentOptions & { channelSize: string; network: Network }
  readonly #keypair: Keypair
  readonly #store: NonNullable<AgentOptions['store']>
  readonly #connections = new Map<string, Connection>()
  readonly #queues = new Map<string, Promise<unknown>>()
  #spent = 0n

  constructor(options: AgentOptions) {
    const network = options.network ?? testnet
    this.#options = { channelSize: '0.1', ...options, network }
    this.#keypair = Keypair.fromSecret(options.secret)
    this.#store = options.store ?? MppStore.memory()
    this.address = this.#keypair.publicKey()
    this.vault = new Vault(options.vault, { signer: keypairSigner(options.secret, network), network })
  }

  /** Total signed over to merchants since this agent was connected, whether or not they delivered. */
  get spent(): string {
    return fromUnits(this.#spent)
  }

  /** What the vault currently allows this agent to spend. */
  async budget(): Promise<AgentRecord> {
    const record = (await this.vault.agents()).find((agent) => agent.address === this.address)
    if (!record) throw new Error(`Agent ${this.address} is not registered in vault ${this.vault.address}`)
    return record
  }

  /** Yield already in open channels that is not signed over yet. It no longer counts in `budget`. */
  async setAside(): Promise<bigint> {
    const { merchants, openChannels } = await this.budget()
    if (openChannels === 0) return 0n
    const amounts = await Promise.all(
      merchants.map(async (merchant) => {
        const channel = await this.vault.findChannel(this.address, merchant)
        const state = channel ? await readChannel(this.#options.network, channel) : null
        if (!channel || !state || state.closing) return 0n
        return state.deposit - ((await this.#signedTotal(channel)) ?? state.withdrawn)
      }),
    )
    return amounts.reduce((sum, amount) => sum + amount, 0n)
  }

  /** Like the global `fetch`, but pays when the server asks for it. */
  fetch(url: string, init?: RequestInit): Promise<Response> {
    const { origin } = new URL(url)
    // Signed totals only go up, so payments to one merchant have to take turns.
    return this.#inTurn(origin, () => this.#fetchNow(url, origin, init))
  }

  /**
   * Closes the channel with a merchant and returns unspent yield to the budget.
   * A channel that was never used can only be closed one-sidedly: the result is
   * then '0', and `reclaim` returns the money after the vault's refund wait.
   */
  close(url: string): Promise<string> {
    const { origin } = new URL(url)
    return this.#inTurn(origin, async () => {
      const { channel, terms } = await this.#known(origin)
      const collected = await this.#askToClose(origin, channel, terms)
      const closed = collected || (await readChannel(this.#options.network, channel))?.closed
      if (!closed) await this.vault.startClose(channel)
      // Forget the channel last: if anything above fails, it can still be closed by force.
      const returned = closed ? await this.#reconcile(channel) : '0'
      await this.#forget(origin)
      return returned
    })
  }

  /**
   * For a merchant that stopped responding: starts a one-sided close. After the
   * vault's refund wait, call `reclaim` with the returned channel address.
   */
  forceClose(url: string): Promise<string> {
    const { origin } = new URL(url)
    return this.#inTurn(origin, async () => {
      const { channel } = await this.#known(origin)
      await this.vault.startClose(channel)
      await this.#forget(origin)
      return channel
    })
  }

  /** Returns the money of a closed channel to the budget. */
  reclaim(channel: string): Promise<string> {
    return this.#reconcile(channel)
  }

  #originKey(origin: string): string {
    return `nibble:agent:${this.vault.address}:${this.address}:${origin}`
  }

  /** The channel in use with a merchant, also one from before a restart. */
  async #known(origin: string): Promise<Pick<Connection, 'channel' | 'terms'>> {
    const known = this.#connections.get(origin) ?? (await this.#store.get(this.#originKey(origin)))
    if (known) return known as Pick<Connection, 'channel' | 'terms'>
    throw new Error(`No known channel with ${origin}. Find one from an earlier run with vault.findChannel`)
  }

  async #forget(origin: string): Promise<void> {
    this.#connections.delete(origin)
    await this.#store.delete(this.#originKey(origin))
  }

  /** Returns false when the merchant has nothing to collect, so it left the channel open. */
  async #askToClose(origin: string, channel: string, terms: PaymentTerms): Promise<boolean> {
    const timestamp = Date.now()
    const signature = Buffer.from(this.#keypair.sign(closeRequestMessage(channel, timestamp))).toString('hex')
    const response = await fetch(new URL(terms.closeUrl, origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel, timestamp, signature }),
    })
    if (!response.ok) {
      throw new PaymentRefusedError(`The merchant did not close the channel (${response.status}). Use forceClose.`)
    }
    return ((await response.json()) as { hash: string | null }).hash !== null
  }

  #inTurn<T>(origin: string, task: () => Promise<T>): Promise<T> {
    const next = (this.#queues.get(origin) ?? Promise.resolve()).catch(() => {}).then(task)
    this.#queues.set(origin, next)
    return next
  }

  async #fetchNow(url: string, origin: string, init?: RequestInit): Promise<Response> {
    // Kept as a template, because a request body can be sent only once.
    const template = new Request(url, init)
    let authorization: string | undefined
    let price = 0n

    for (let step = 0; step < MAX_STEPS; step++) {
      const connection = this.#connections.get(origin)
      const request = new Request(template.clone(), { redirect: 'error' })
      if (connection) request.headers.set('X-Channel', connection.channel)
      if (authorization) request.headers.set('Authorization', authorization)
      const response = await fetch(request)
      if (connection && authorization && response.headers.has('Payment-Receipt')) {
        this.#emit({ type: 'paid', channel: connection.channel, url, price: fromUnits(price), spent: this.spent })
      }
      if (response.status !== 402 && response.status !== 409) return response

      if (connection && response.headers.has('WWW-Authenticate')) {
        // A second signature would pay a second time for the same request.
        if (authorization) throw new PaymentRefusedError(`${origin} did not accept a signed payment`)
        price = this.#checkPrice(response)
        authorization = await this.#sign(connection, response)
        continue
      }

      const refusal = await readRefusal(response)
      if (!refusal) return response
      this.#checkTerms(refusal.terms, origin)
      if (refusal.error === 'channel_exhausted' && connection) {
        // The same signature is sent again once the channel can cover it.
        await this.#topUp(connection, toUnits(refusal.terms.price), authorization !== undefined)
      } else if (refusal.error === 'channel_required' && !connection) {
        await this.#connect(origin, refusal.terms)
      } else if (refusal.error === 'channel_closed' && connection && !authorization) {
        // Lets the merchant finish collecting before the refund is claimed.
        await this.#askToClose(origin, connection.channel, refusal.terms)
        this.#connections.delete(origin)
      } else {
        throw new PaymentRefusedError(`${refusal.error}: ${refusal.detail}`)
      }
    }
    throw new PaymentRefusedError(`${origin} kept asking for payment`)
  }

  /** The merchant names the price, so never sign more than the agent agreed to. */
  #checkPrice(response: Response): bigint {
    const amount = (Challenge.fromResponse(response).request as { amount?: unknown }).amount
    if (typeof amount !== 'string' || !/^\d+$/.test(amount)) throw new PaymentRefusedError('The price is not valid')
    this.#checkAffordable(BigInt(amount))
    return BigInt(amount)
  }

  #checkAffordable(price: bigint): void {
    const { maxPrice } = this.#options
    if (price > toUnits(maxPrice)) {
      throw new PaymentRefusedError(`The price ${fromUnits(price)} is above this agent's maximum of ${maxPrice}`)
    }
  }

  #checkTerms(terms: PaymentTerms, origin: string): void {
    if (terms.network !== this.#options.network.id) throw new PaymentRefusedError(`Wrong network: ${terms.network}`)
    if (new URL(terms.closeUrl, origin).origin !== origin) throw new PaymentRefusedError('The close URL is on another site')
    const { merchants } = this.#options
    if (merchants && merchants[origin] !== terms.recipient) {
      throw new PaymentRefusedError(`${origin} asks to pay a recipient that is not configured for it`)
    }
    this.#checkAffordable(toUnits(terms.price))
  }

  /** Reuses the open channel with this merchant, or opens a new one. */
  async #connect(origin: string, terms: PaymentTerms): Promise<void> {
    let channel = await this.vault.findChannel(this.address, terms.recipient)
    if (channel && !(await this.#isUsable(origin, channel, terms))) {
      await this.#reconcile(channel)
      channel = undefined
    }
    if (!channel) {
      const amount = await this.#nextFunding(toUnits(terms.price))
      const { value, hash } = await budgetErrors(() => this.vault.openChannel(this.address, terms.recipient, amount))
      channel = value
      this.#emit({ type: 'channel_opened', channel, merchant: terms.recipient, amount: fromUnits(amount), hash })
    }
    const client = Mppx.create({
      polyfill: false,
      methods: [
        stellar.channel({
          commitmentKey: this.#keypair,
          // The merchant cannot make the agent sign for any other channel.
          allowedChannels: [channel],
          store: this.#store,
          network: this.#options.network.id,
        }),
      ],
    })
    await this.#store.put(this.#originKey(origin), { channel, terms })
    this.#connections.set(origin, { channel, terms, sign: (response) => client.createCredential(response) })
  }

  /** False means the channel is closed and its money can be collected. */
  async #isUsable(origin: string, channel: string, terms: PaymentTerms): Promise<boolean> {
    const { network } = this.#options
    const state = await readChannel(network, channel)
    if (!state || state.closing) return false
    if ((await this.#signedTotal(channel)) !== undefined) return true
    // We no longer know how much was signed. Start over rather than trust the merchant's number.
    return !(await this.#askToClose(origin, channel, terms))
  }

  async #topUp(connection: Connection, price: bigint, signed: boolean): Promise<void> {
    const state = await readChannel(this.#options.network, connection.channel)
    const total = (await this.#signedTotal(connection.channel)) ?? 0n
    if (state && total + (signed ? 0n : price) <= state.deposit) {
      throw new PaymentRefusedError('The merchant claims that the channel is empty, but it is not')
    }
    const amount = await this.#nextFunding(price)
    const { hash } = await budgetErrors(() => this.vault.topUp(connection.channel, amount))
    this.#emit({ type: 'channel_topped_up', channel: connection.channel, amount: fromUnits(amount), hash })
  }

  /** How much to move into a channel: the usual size, or whatever is left. */
  async #nextFunding(price: bigint): Promise<bigint> {
    const { credit, dailyRemaining, active } = await this.budget()
    if (!active) throw new BudgetExhaustedError('The owner stopped this agent')
    const size = toUnits(this.#options.channelSize)
    const amount = [size > price ? size : price, credit, dailyRemaining].reduce((a, b) => (a < b ? a : b))
    if (amount < price) {
      const reason = credit < price ? `only ${fromUnits(credit)} of yield is left` : 'the daily limit is reached'
      throw new BudgetExhaustedError(`Cannot pay ${fromUnits(price)}: ${reason}`)
    }
    return amount
  }

  async #reconcile(channel: string): Promise<string> {
    const { value, hash } = await this.vault.reconcile(channel)
    this.#emit({ type: 'channel_closed', channel, returned: fromUnits(value), hash })
    return fromUnits(value)
  }

  /** The highest total signed for a channel, if this agent remembers it. */
  async #signedTotal(channel: string): Promise<bigint | undefined> {
    const key = `stellar:channel:client:${this.#options.network.id}:${channel}:cumulative`
    const record = (await this.#store.get(key)) as { amount: string } | null | undefined
    return record ? BigInt(record.amount) : undefined
  }

  async #sign({ channel, sign }: Connection, response: Response): Promise<string> {
    const before = (await this.#signedTotal(channel)) ?? 0n
    const authorization = await sign(response)
    this.#spent += (await this.#signedTotal(channel))! - before
    return authorization
  }

  #emit(event: AgentEvent): void {
    this.#options.onEvent?.(event)
  }
}

async function readRefusal(response: Response): Promise<Refusal | null> {
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as Partial<Refusal> | null
  return body?.error && body.terms ? (body as Refusal) : null
}

const OUT_OF_BUDGET: number[] = [
  VaultErrorCode.AgentNotActive,
  VaultErrorCode.InsufficientCredit,
  VaultErrorCode.DailyLimitExceeded,
  VaultErrorCode.PrincipalProtected,
  VaultErrorCode.Paused,
]

async function budgetErrors<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    if (!(error instanceof ContractError) || error.code === undefined) throw error
    if (OUT_OF_BUDGET.includes(error.code)) {
      throw new BudgetExhaustedError(`The vault refused to release more yield (error ${error.code})`)
    }
    if (error.code === VaultErrorCode.MerchantNotAllowed) {
      throw new PaymentRefusedError('The vault owner has not approved this merchant')
    }
    throw error
  }
}
