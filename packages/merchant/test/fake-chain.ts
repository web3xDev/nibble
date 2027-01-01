import { CHANNEL_WASM_HASH, testnet } from '@nibble/core'
import {
  Address,
  Contract,
  Keypair,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  hash,
  nativeToScVal,
  scValToNative,
  type Transaction,
  xdr,
} from '@stellar/stellar-sdk'

export type FakeChannel = {
  wasmHash: string
  token: string
  funder: string
  recipient: string
  key: string
  refundWait: number
  withdrawn: bigint
  balance: bigint
  closesAt?: number
}

export const LEDGER = 1_000
export const randomContract = () => StrKey.encodeContract(Keypair.random().rawPublicKey() as Buffer)

type Call = { source: string; contract: string; method: string; args: any[]; commit: boolean }
type FakeContract = Record<string, (args: any[], call: Call) => xdr.ScVal>

const i128 = (value: bigint) => nativeToScVal(value, { type: 'i128' })
const address = (value: string) => Address.fromString(value).toScVal()
const nothing = nativeToScVal(null)

function parseCall(envelope: string, commit: boolean): Call {
  const transaction = TransactionBuilder.fromXDR(envelope, testnet.passphrase) as Transaction
  const { invokeContract } = (transaction.operations[0] as any).func
  return {
    source: transaction.source,
    contract: Address.fromScAddress(invokeContract.contractAddress).toString(),
    method: String(invokeContract.functionName),
    args: invokeContract.args.map(scValToNative),
    commit,
  }
}

/** What the channel contract checks a signature against. */
function commitment(channel: string, amount: bigint): Buffer {
  const fields = { amount, channel: Address.fromString(channel), domain: 'chancmmt', network: hash(Buffer.from(testnet.passphrase)) }
  const type = { amount: ['symbol', 'i128'], channel: ['symbol'], domain: ['symbol', 'symbol'], network: ['symbol', 'bytes'] }
  return Buffer.from(nativeToScVal(fields, { type } as any).toXDR())
}

/** Every account exists, with enough XLM for fees. */
function accountEntry(key: string): string | undefined {
  const { account } = JSON.parse(JSON.stringify(xdr.LedgerKey.fromXDR(key, 'base64')))
  if (!account) return undefined
  const rest = { balance: '1000000000', seq_num: '1', num_sub_entries: 0, inflation_dest: null, flags: 0 }
  const entry = { account: { ...account, ...rest, home_domain: '', thresholds: '01000000', signers: [], ext: 'v0' } }
  return (xdr.LedgerEntryData as any).fromJson(entry).toXDR('base64')
}

function instanceEntry(key: string, contract: string, wasm: string, storage: unknown[]) {
  const val = { contract_instance: { executable: { wasm }, storage } }
  const data = { contract_data: { ext: 'v0', contract, key: 'ledger_key_contract_instance', durability: 'persistent', val } }
  const entry = (xdr.LedgerEntryData as any).fromJson(data).toXDR('base64')
  return { key, xdr: entry, lastModifiedLedgerSeq: 1, liveUntilLedgerSeq: 100_000 }
}

/** Fails the simulated call the way a contract does. */
export function contractError(code: number): Error {
  return new Error(`HostError: Error(Contract, #${code})`)
}

/** Answers the RPC requests of the code under test from memory. */
export class FakeChain {
  readonly channels = new Map<string, FakeChannel>()
  /** Other contracts, for example a vault. */
  readonly contracts = new Map<string, FakeContract>()
  /** The code of those contracts, by address. */
  readonly code = new Map<string, string>()
  readonly events: { contract: string; topics: xdr.ScVal[]; value: xdr.ScVal }[] = []
  /** Every call that was sent as a transaction. */
  readonly sent: Call[] = []
  online = true
  /** Makes the network refuse every transaction. */
  failSends = false
  /** Makes transactions fail after they were accepted. */
  failOnLedger = false
  /** How long every answer takes. */
  delayMs = 0
  /** The highest fee each account offered, in stroops. */
  readonly fees = new Map<string, number>()
  /** The most transactions each account had waiting for confirmation at once. */
  readonly maxUnconfirmed = new Map<string, number>()
  readonly #unconfirmed = new Map<string, number>()
  requests = 0
  readonly #realFetch = globalThis.fetch

  constructor() {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (!request.url.startsWith(testnet.rpcUrl)) return this.#realFetch(request)
      this.requests++
      if (this.delayMs) await new Promise((resolve) => setTimeout(resolve, this.delayMs))
      if (!this.online) throw new Error('offline')
      const { id, method, params } = (await request.json()) as any
      return Response.json({ jsonrpc: '2.0', id, result: this.#answer(method, params) })
    }) as typeof fetch
  }

  restore() {
    globalThis.fetch = this.#realFetch
  }

  add(channel: Partial<FakeChannel> & Pick<FakeChannel, 'token' | 'recipient' | 'key'>): string {
    const address = randomContract()
    const defaults = { wasmHash: CHANNEL_WASM_HASH, funder: randomContract(), refundWait: 60, withdrawn: 0n, balance: 100_000n }
    this.channels.set(address, { ...defaults, ...channel })
    return address
  }

  #answer(method: string, params: any): unknown {
    if (method === 'getLatestLedger') {
      // An empty ledger: all zeros is valid XDR.
      const [headerXdr, metadataXdr] = [324, 412].map((size) => Buffer.alloc(size).toString('base64'))
      return { id: '0', sequence: LEDGER, protocolVersion: 30, closeTime: '1', headerXdr, metadataXdr }
    }
    if (method === 'getHealth') return { status: 'healthy', latestLedger: LEDGER, oldestLedger: 1, ledgerRetentionWindow: LEDGER }
    if (method === 'getEvents') return this.#eventsFor(params)
    if (method === 'getLedgerEntries') return { latestLedger: LEDGER, entries: params.keys.flatMap((key: string) => this.#entry(key)) }
    if (method === 'simulateTransaction') {
      const footprint = { transactionData: new SorobanDataBuilder().build().toXDR('base64') }
      try {
        const xdr = this.#run(parseCall(params.transaction, false)).toXDR('base64')
        return { latestLedger: LEDGER, minResourceFee: '1', ...footprint, results: [{ xdr, auth: [] }] }
      } catch (error) {
        return { latestLedger: LEDGER, error: (error as Error).message }
      }
    }
    if (method === 'sendTransaction') {
      const call = parseCall(params.transaction, true)
      const transaction = TransactionBuilder.fromXDR(params.transaction, testnet.passphrase)
      const hash = Buffer.from(transaction.hash()).toString('hex')
      if (this.failSends) return { status: 'TRY_AGAIN_LATER', hash, latestLedger: LEDGER, latestLedgerCloseTime: '1' }
      this.sent.push(call)
      this.fees.set(call.source, Number(transaction.fee))
      const waiting = (this.#unconfirmed.get(call.source) ?? 0) + 1
      this.#unconfirmed.set(call.source, waiting)
      this.maxUnconfirmed.set(call.source, Math.max(waiting, this.maxUnconfirmed.get(call.source) ?? 0))
      this.#results.set(hash, { envelopeXdr: params.transaction, source: call.source, value: this.failOnLedger ? undefined : this.#run(call) })
      return { status: 'PENDING', hash, latestLedger: LEDGER, latestLedgerCloseTime: '1' }
    }
    if (method === 'getTransaction') {
      const { envelopeXdr, source, value } = this.#results.get(params.hash)!
      this.#unconfirmed.set(source, 0)
      const meta = {
        v4: {
          ext: 'v0',
          tx_changes_before: [],
          operations: [],
          tx_changes_after: [],
          soroban_meta: { ext: 'v0', return_value: JSON.parse(JSON.stringify(value ?? nothing)) },
          events: [],
          diagnostic_events: [],
        },
      }
      const result = { fee_charged: '1', result: value ? { tx_success: [] } : { tx_failed: [] }, ext: 'v0' }
      return {
        status: value ? 'SUCCESS' : 'FAILED',
        latestLedger: LEDGER,
        latestLedgerCloseTime: '1',
        oldestLedger: 1,
        oldestLedgerCloseTime: '1',
        ledger: LEDGER,
        createdAt: '1',
        applicationOrder: 1,
        feeBump: false,
        envelopeXdr,
        resultXdr: (xdr.TransactionResult as any).fromJson(result).toXDR('base64'),
        resultMetaXdr: (xdr.TransactionMeta as any).fromJson(meta).toXDR('base64'),
      }
    }
    throw new Error(`Unexpected RPC method ${method}`)
  }

  readonly #results = new Map<string, { envelopeXdr: string; source: string; value: xdr.ScVal | undefined }>()

  /** Only `commit` calls may change anything. Unknown calls are errors, not guesses. */
  #run(call: Call): xdr.ScVal {
    const { contract, method, args, commit } = call
    const channel = this.channels.get(contract)
    if (channel) return this.#runChannel(channel, method, args, commit)
    const custom = this.contracts.get(contract)?.[method]
    if (custom) return custom(args, call)
    const holder = this.channels.get(args[0])
    if (method === 'balance' && holder?.token === contract) return i128(holder.balance)
    throw new Error(`Unexpected call of ${method} on ${contract}`)
  }

  #runChannel(channel: FakeChannel, method: string, args: any[], commit: boolean): xdr.ScVal {
    const getters: Record<string, () => xdr.ScVal> = {
      balance: () => i128(channel.balance),
      withdrawn: () => i128(channel.withdrawn),
      deposited: () => i128(channel.balance + channel.withdrawn),
      refund_waiting_period: () => nativeToScVal(channel.refundWait, { type: 'u32' }),
      token: () => address(channel.token),
      from: () => address(channel.funder),
      to: () => address(channel.recipient),
    }
    if (getters[method]) return getters[method]!()
    if (method !== 'close' && method !== 'settle') throw new Error(`Unexpected channel call ${method}`)
    const [total, signature] = args as [bigint, Uint8Array]
    const message = commitment(this.#addressOf(channel), total)
    if (!Keypair.fromPublicKey(channel.key).verify(message, Buffer.from(signature))) throw new Error('bad signature')
    const due = total - channel.withdrawn
    if (due > channel.balance) throw contractError(10)
    if (commit) Object.assign(channel, { withdrawn: total, balance: channel.balance - due })
    if (commit && method === 'close') channel.closesAt = LEDGER
    return nothing
  }

  #addressOf(channel: FakeChannel): string {
    return [...this.channels].find(([, value]) => value === channel)![0]
  }

  /** One event per page, like a server whose events are far apart. */
  #eventsFor({ filters, startLedger, pagination }: any) {
    const [{ topics, contractIds }] = filters
    const matching = this.events
      .map((event) => ({ ...event, topics: event.topics.map((topic) => topic.toXDR('base64')) }))
      .filter((event) => JSON.stringify(event.topics) === JSON.stringify(topics[0]) && (!contractIds || contractIds.includes(event.contract)))
    const at = pagination?.cursor ? Number(pagination.cursor.split('-')[1]) : 0
    if (at === 0 && !(startLedger >= 1)) throw new Error('A first page needs a start')
    const events = matching.slice(at, at + 1).map((event) => ({
      type: 'contract',
      ledger: LEDGER,
      ledgerClosedAt: '1',
      contractId: event.contract,
      id: String(at),
      inSuccessfulContractCall: true,
      operationIndex: 0,
      transactionIndex: 0,
      txHash: '',
      topic: event.topics,
      value: event.value.toXDR('base64'),
    }))
    const ledger = at + 1 >= matching.length ? LEDGER : 1
    return { events, cursor: `${BigInt(ledger) << 32n}-${at + 1}`, latestLedger: LEDGER, oldestLedger: 1, latestLedgerCloseTime: '1', oldestLedgerCloseTime: '1' }
  }

  #entry(key: string): unknown[] {
    const account = accountEntry(key)
    if (account) return [{ key, xdr: account, lastModifiedLedgerSeq: 1 }]
    const isAsked = ([address]: [string, unknown]) => new Contract(address).getFootprint().toXDR('base64') === key
    const other = [...this.code].find(isAsked)
    if (other) return [instanceEntry(key, other[0], other[1], [])]
    const found = [...this.channels].find(isAsked)
    if (!found) return []
    const [address, channel] = found
    const values: [string, xdr.ScVal][] = [
      ['Token', Address.fromString(channel.token).toScVal()],
      ['From', Address.fromString(channel.funder).toScVal()],
      ['To', Address.fromString(channel.recipient).toScVal()],
      ['CommitmentKey', nativeToScVal(StrKey.decodeEd25519PublicKey(channel.key), { type: 'bytes' })],
      ['RefundWaitingPeriod', nativeToScVal(channel.refundWait, { type: 'u32' })],
      ['WithdrawnAmount', nativeToScVal(channel.withdrawn, { type: 'i128' })],
    ]
    if (channel.closesAt !== undefined) values.push(['CloseEffectiveAtLedger', nativeToScVal(channel.closesAt, { type: 'u32' })])
    const storage = values.map(([name, val]) => ({ key: { vec: [{ symbol: name }] }, val: JSON.parse(JSON.stringify(val)) }))
    return [instanceEntry(key, address, channel.wasmHash, storage)]
  }
}
