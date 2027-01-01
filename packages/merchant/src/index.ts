import { createHmac } from 'node:crypto'
import {
  CHANNEL_WASM_HASH,
  arg,
  closeRequestMessage,
  fromUnits,
  keypairSigner,
  readChannel,
  send,
  testnet,
  toUnits,
} from '@nibble/core'
import type { ChannelState, Network } from '@nibble/core'
import type { Store } from '@nibble/core/store'
import { Mppx, stellar } from '@stellar/mpp/channel/server'
import { Keypair } from '@stellar/stellar-sdk'
import { Credential } from 'mppx'

/** Header in which an agent names the channel it pays from. */
export const CHANNEL_HEADER = 'X-Channel'

const REFRESH_MS = 5_000
const IDLE_REFRESH_MS = 30_000
const WATCH_MS = 10_000
const COLLECT_RETRY_MS = 60_000
const CLOSE_REQUEST_TTL_MS = 60_000
const CHANNELS_KEY = 'nibble:channels'

export type MerchantOptions = {
  /** Secret key of the account that gets paid. It also pays the closing fees. */
  secret: string
  /** The token that prices are in. */
  token: string
  /** More tokens accepted at the same price, such as another dollar. No others are. */
  alsoAccept?: readonly string[]
  /** Remembers signed payments. Use `sqliteStore` so a restart loses nothing. */
  store: Store
  /** Signs payment challenges. At least 32 characters, the same after a restart. Derived from `secret` by default. */
  challengeSecret?: string
  /** Where agents can ask for their channel to be closed. */
  closePath?: string
  /** Shortest accepted refund wait, in ledgers of about 5 seconds. */
  minRefundWait?: number
  /** Channels without payments for this long are collected and closed. */
  idleMs?: number
  /** Collects from a channel once it owes this much, and leaves it open for more payments. */
  collectAt?: string
  network?: Network
  onEvent?: (event: MerchantEvent) => void
}

export type MerchantEvent =
  | { type: 'opened'; channel: string; funder: string; key: string; deposit: string }
  | { type: 'paid'; channel: string; key: string; amount: string; total: string }
  /** Money was collected from a channel that stays open. */
  | { type: 'collected'; channel: string; key: string; collected: string; hash: string }
  | { type: 'closed'; channel: string; key: string; collected: string; hash: string | null }

/** What an agent has to know before it can pay. Sent with every refusal. */
export type PaymentTerms = {
  recipient: string
  token: string
  network: string
  channelWasmHash: string
  minRefundWait: number
  price: string
  /** A path on the merchant's site. The merchant may not know its own address, such as behind a proxy. */
  closeUrl: string
}

export type RefusalCode =
  | 'channel_required'
  | 'channel_rejected'
  | 'channel_exhausted'
  | 'channel_closed'
  | 'channel_unavailable'

export type ChargeResult =
  | { paid: false; response: Response }
  /** `payer` is the account that signed. `respond` adds the payment receipt to the response. */
  | { paid: true; channel: string; payer: string; respond: (response: Response) => Response }

type Session = {
  address: string
  state: ChannelState
  checkedAt: number
  paidAt: number
  payments: ReturnType<typeof createPayments>
  closing?: Promise<string | null>
  collecting?: Promise<void>
  /** Collecting failed, so it waits until then before it tries again. */
  collectAfter?: number
}

/** What the MPP SDK stores for the latest payment of a channel. */
type SignedTotal = { amount: string; signature: string; closing?: boolean }

class Rejected extends Error {}

/**
 * Sells HTTP responses to agents, paid through MPP channels.
 *
 * The official SDK serves one channel that is known in advance. This class
 * admits any number of channels at runtime, so every agent brings its own, and
 * checks the chain in the background instead of on every payment.
 */
export class Merchant {
  readonly address: string
  readonly #options: Required<Omit<MerchantOptions, 'onEvent' | 'collectAt'>> & Pick<MerchantOptions, 'onEvent'>
  readonly #keypair: Keypair
  readonly #collectAt: bigint | undefined
  readonly #sessions = new Map<string, Promise<Session>>()
  #watcher: NodeJS.Timeout | undefined

  constructor(options: MerchantOptions) {
    this.#keypair = Keypair.fromSecret(options.secret)
    this.#options = {
      alsoAccept: [],
      closePath: '/channels/close',
      minRefundWait: 60,
      idleMs: 600_000,
      network: testnet,
      ...options,
      challengeSecret: options.challengeSecret ?? deriveChallengeSecret(this.#keypair),
    }
    this.#collectAt = options.collectAt === undefined ? undefined : toUnits(options.collectAt)
    this.address = this.#keypair.publicKey()
  }

  /**
   * Reloads known channels and starts watching them, so that money is collected
   * before a one-sided close takes effect. Call it once at startup.
   */
  async start(): Promise<void> {
    await Promise.all((await this.#known()).map((channel) => this.#session(channel).catch(logCloseFailure)))
    this.#watcher ??= setInterval(() => void this.watch(), WATCH_MS)
    this.#watcher.unref()
  }

  stop(): void {
    clearInterval(this.#watcher)
    this.#watcher = undefined
  }

  /**
   * Turns a function that answers requests into one that is paid for every
   * answer. It also handles requests to close a channel, and calls `start`.
   *
   * The answer is prepared before the payment is taken, so that an answer that
   * fails is free. It should not change anything, as the payment can still fail.
   */
  sell(price: string, answer: (request: Request) => Response | Promise<Response>): (request: Request) => Promise<Response> {
    toUnits(price)
    void this.start().catch(logCloseFailure)
    return async (request) => {
      const { method, url, headers } = request
      if (method === 'POST' && new URL(url).pathname === this.#options.closePath) return this.handleClose(request)
      // Without a payment there is nothing to prepare: this only tells the price.
      const prepared = headers.has('Authorization') ? await answer(request.clone()) : undefined
      if (prepared && !prepared.ok) return prepared
      const payment = await this.charge(request, price)
      return payment.paid ? payment.respond(prepared ?? (await answer(request))) : payment.response
    }
  }

  /** Charges `price` for a request. Prepare the response first: a failed lookup should not cost anything. */
  async charge(request: Request, price: string): Promise<ChargeResult> {
    const units = toUnits(price)
    const refuse = (status: number, error: RefusalCode, detail: string): ChargeResult => ({
      paid: false,
      response: Response.json({ error, detail, terms: this.#terms(price) }, { status }),
    })

    const address = request.headers.get(CHANNEL_HEADER)
    if (!address) return refuse(402, 'channel_required', `Open a channel and send its address as ${CHANNEL_HEADER}`)

    let session: Session
    try {
      session = await this.#session(address)
      await this.#refresh(session, REFRESH_MS)
    } catch (error) {
      if (error instanceof Rejected) return refuse(402, 'channel_rejected', error.message)
      return refuse(503, 'channel_unavailable', 'The channel could not be checked. Try again.')
    }
    if (session.closing || session.state.closing || (await this.#isLatched(address))) {
      // Collect now: after the waiting period the funder can take everything back.
      if (!session.closing) void this.#close(session).catch(logCloseFailure)
      return refuse(409, 'channel_closed', 'This channel is closing. Open a new one.')
    }

    // A signature for more than the deposit is valid but can never be collected.
    const signed = await this.#signed(address)
    const offered = offeredTotal(request)
    const needed = offered !== undefined && offered > signed + units ? offered : signed + units
    if (needed > session.state.deposit) {
      await this.#refresh(session, 0).catch(() => {})
      if (needed > session.state.deposit) {
        return refuse(402, 'channel_exhausted', `The channel holds ${fromUnits(session.state.deposit)}. Top it up.`)
      }
    }

    const result = await session.payments.channel({ amount: price, channel: address })(request)
    if (result.status === 402) return { paid: false, response: result.challenge }

    session.paidAt = Date.now()
    const total = await this.#signed(address)
    this.#emit({ type: 'paid', channel: address, key: session.state.key, amount: price, total: fromUnits(total) })
    if (this.#isDue(session, total)) void this.#collect(session).catch(logCloseFailure)
    return { paid: true, channel: address, payer: session.state.key, respond: (response) => result.withReceipt(response) }
  }

  /** Handles an agent's signed request to close its own channel. */
  async handleClose(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const { channel, timestamp, signature } = body ?? {}
    if (typeof channel !== 'string' || typeof timestamp !== 'number' || typeof signature !== 'string') {
      return Response.json({ error: 'invalid_request' }, { status: 400 })
    }
    const session = await this.#session(channel).catch(() => null)
    if (!session) return Response.json({ error: 'unknown_channel' }, { status: 404 })
    const fresh = Math.abs(Date.now() - timestamp) < CLOSE_REQUEST_TTL_MS
    const message = closeRequestMessage(channel, timestamp)
    if (!fresh || !verifies(session.state.key, message, signature)) {
      return Response.json({ error: 'invalid_signature' }, { status: 403 })
    }
    try {
      return Response.json({ hash: await this.#close(session) })
    } catch (error) {
      logCloseFailure(error)
      return Response.json({ error: 'close_failed' }, { status: 502 })
    }
  }

  /**
   * Collects from channels that are closing or idle, and waits until that is
   * done. Runs on a timer after `start`.
   */
  async watch(): Promise<void> {
    // Goes by the stored list, so a channel that could not be read before is tried again.
    await Promise.all((await this.#known()).map((channel) => this.#watchOne(channel).catch(logCloseFailure)))
  }

  async #known(): Promise<string[]> {
    return (await this.#options.store.get(CHANNELS_KEY)) ?? []
  }

  async #watchOne(address: string): Promise<void> {
    const session = await this.#session(address)
    if (session.closing) {
      await session.closing
      return
    }
    await this.#refresh(session, IDLE_REFRESH_MS)
    const latched = await this.#isLatched(address)
    const idle = Date.now() - session.paidAt > this.#options.idleMs && (await this.#signed(address)) > 0n
    if (session.state.closing || latched || idle) await this.#close(session)
    else if (this.#isDue(session, await this.#signed(address))) await this.#collect(session)
  }

  /** Channels this merchant is serving right now. */
  async channels(): Promise<{ channel: string; key: string; deposit: string; signed: string; collected: string }[]> {
    const results = await Promise.allSettled(this.#sessions.values())
    const sessions = results.flatMap((r) => (r.status === 'fulfilled' && !r.value.closing ? [r.value] : []))
    const open = await Promise.all(
      sessions.map(async ({ address, state }) => {
        if (await this.#isLatched(address)) return []
        const signed = fromUnits(await this.#signed(address))
        return [{ channel: address, key: state.key, deposit: fromUnits(state.deposit), signed, collected: fromUnits(state.withdrawn) }]
      }),
    )
    return open.flat()
  }

  #terms(price: string): PaymentTerms {
    const { token, network, minRefundWait, closePath } = this.#options
    return {
      recipient: this.address,
      token,
      network: network.id,
      channelWasmHash: CHANNEL_WASM_HASH,
      minRefundWait,
      price,
      closeUrl: closePath,
    }
  }

  /** Returns the session of an admitted channel, admitting it first if it is new. */
  #session(address: string): Promise<Session> {
    let session = this.#sessions.get(address)
    if (!session) {
      session = this.#admit(address)
      this.#sessions.set(address, session)
      // Forget failures, so that junk addresses do not pile up in memory.
      session.catch(() => this.#sessions.delete(address))
    }
    return session
  }

  async #admit(address: string): Promise<Session> {
    const { network, store, token, alsoAccept, minRefundWait, challengeSecret } = this.#options
    const state = await readChannel(network, address)
    if (!state) throw new Rejected('Not a payment channel')
    // The code decides what the channel does, so it has to be the known build.
    if (state.wasmHash !== CHANNEL_WASM_HASH) throw new Rejected('Unknown channel contract')
    if (state.recipient !== this.address) throw new Rejected('The channel pays someone else')
    if (state.token !== token && !alsoAccept.includes(state.token)) throw new Rejected('The channel holds another token')
    if (state.refundWait < minRefundWait) throw new Rejected(`The refund wait is below ${minRefundWait} ledgers`)

    await store.update(CHANNELS_KEY, (known: string[] | null) =>
      known?.includes(address)
        ? { op: 'noop', result: undefined }
        : { op: 'set', value: [...(known ?? []), address], result: undefined },
    )
    const now = Date.now()
    const { funder, key, deposit } = state
    if (!state.closing) this.#emit({ type: 'opened', channel: address, funder, key, deposit: fromUnits(deposit) })
    const payments = createPayments({ address, state, store, challengeSecret, network })
    return { address, state, checkedAt: now, paidAt: now, payments }
  }

  async #refresh(session: Session, maxAgeMs: number): Promise<void> {
    if (Date.now() - session.checkedAt < maxAgeMs) return
    const state = await readChannel(this.#options.network, session.address)
    if (!state) throw new Error(`Channel ${session.address} disappeared`)
    // A server that is a little behind must not make collected money look owed again.
    const withdrawn = state.withdrawn > session.state.withdrawn ? state.withdrawn : session.state.withdrawn
    session.state = { ...state, withdrawn }
    session.checkedAt = Date.now()
  }

  /** The highest total the agent has signed for this channel. */
  async #signed(address: string): Promise<bigint> {
    const record = await this.#options.store.get(`stellar:channel:cumulative:${address}`)
    return BigInt(record?.amount ?? 0)
  }

  /**
   * Once a close begins, the MPP SDK never accepts another payment for the
   * channel, even if that close failed or the process restarted.
   */
  async #isLatched(address: string): Promise<boolean> {
    return (await this.#options.store.get(`stellar:channel:cumulative:${address}`))?.closing === true
  }

  #isDue({ state, closing, collectAfter = 0 }: Session, signed: bigint): boolean {
    return this.#collectAt !== undefined && !closing && Date.now() >= collectAfter && signed - state.withdrawn >= this.#collectAt
  }

  /** Collects what is owed so far. The channel stays open, so the agent can go on paying meanwhile. */
  #collect(session: Session): Promise<void> {
    session.collecting ??= this.#collectNow(session)
      .catch((error) => {
        session.collectAfter = Date.now() + COLLECT_RETRY_MS
        throw error
      })
      .finally(() => delete session.collecting)
    return session.collecting
  }

  async #collectNow(session: Session): Promise<void> {
    const { address } = session
    const { network, store, secret } = this.#options
    // A transaction from before a restart may have collected already.
    await this.#refresh(session, 0)
    const { state } = session
    const due: SignedTotal | null = await store.get(`stellar:channel:cumulative:${address}`)
    if (!due || due.closing) return
    const total = BigInt(due.amount)
    if (!this.#isDue(session, total)) return
    const { hash } = await send(network, keypairSigner(secret, network), address, 'settle', signedArgs(due))
    session.state = { ...session.state, withdrawn: total }
    this.#emit({ type: 'collected', channel: address, key: state.key, collected: fromUnits(total - state.withdrawn), hash })
  }

  /**
   * Collects the signed total and closes the channel. Safe to call twice.
   * Returns null without closing when nothing was ever signed.
   */
  #close(session: Session): Promise<string | null> {
    session.closing ??= this.#closeNow(session).finally(() => delete session.closing)
    return session.closing
  }

  async #closeNow(session: Session): Promise<string | null> {
    const { address } = session
    const { network, store, secret } = this.#options
    // One after the other, so that the same payments are not reported twice.
    await session.collecting?.catch(logCloseFailure)
    await this.#refresh(session, 0)

    // Latches and reads in one step, so no payment can slip in between. A channel
    // without payments is left alone: the first one may be on its way.
    const key = `stellar:channel:cumulative:${address}`
    const due = await store.update(key, (record: SignedTotal | null) =>
      record?.signature
        ? { op: 'set', value: { ...record, closing: true }, result: record }
        : { op: 'noop', result: null },
    )
    const { withdrawn, deposit, closed } = session.state
    const unpaid = due !== null && BigInt(due.amount) > withdrawn
    let hash: string | null = null
    // Even after the waiting period, the money can be collected until it is refunded.
    // Without anything to collect, closing still gives the agent its unspent yield back.
    if (due && (unpaid ? deposit > withdrawn : !closed)) {
      const sent = await send(network, keypairSigner(secret, network), address, 'close', signedArgs(due))
      hash = sent.hash
    } else if (!closed) {
      return null
    }

    this.#sessions.delete(address)
    await store.update(CHANNELS_KEY, (known: string[] | null) => ({
      op: 'set',
      value: (known ?? []).filter((channel) => channel !== address),
      result: undefined,
    }))
    // Someone may still ask about a channel that was collected and announced before.
    if (hash || unpaid || !due) {
      const collected = fromUnits(hash ? BigInt(due!.amount) - withdrawn : withdrawn)
      this.#emit({ type: 'closed', channel: address, key: session.state.key, collected, hash })
    }
    return hash
  }

  #emit(event: MerchantEvent): void {
    this.#options.onEvent?.(event)
  }
}

function signedArgs({ amount, signature }: SignedTotal) {
  return [arg.i128(BigInt(amount)), arg.bytes(Buffer.from(signature, 'hex'))]
}

function createPayments(options: {
  address: string
  state: ChannelState
  store: Store
  challengeSecret: string
  network: Network
}) {
  const { address, state, store, challengeSecret, network } = options
  return Mppx.create({
    secretKey: challengeSecret,
    realm: state.recipient,
    methods: [
      stellar.channel({
        channel: address,
        commitmentKey: state.key,
        recipient: state.recipient,
        currency: state.token,
        network: network.id,
        rpcUrl: network.rpcUrl,
        store,
        // Merchant checks the chain itself, in the background.
        checkOnChainState: false,
      }),
    ],
  })
}

/** One-way, so a challenge says nothing about the account's secret key. */
function deriveChallengeSecret(keypair: Keypair): string {
  return createHmac('sha256', keypair.rawSecretKey()).update('nibble payment challenges').digest('hex')
}

/** The total an agent offers to have signed, before the signature is checked. */
function offeredTotal(request: Request): bigint | undefined {
  if (!request.headers.has('Authorization')) return undefined
  try {
    const { amount } = Credential.fromRequest<{ amount: string }>(request).payload
    return /^\d+$/.test(amount) ? BigInt(amount) : undefined
  } catch {
    return undefined
  }
}

function verifies(key: string, message: Buffer, signature: string): boolean {
  try {
    return Keypair.fromPublicKey(key).verify(message, Buffer.from(signature, 'hex'))
  } catch {
    return false
  }
}

function logCloseFailure(error: unknown): void {
  console.error('[nibble] Checking or closing a channel failed. It will be tried again:', error)
}
