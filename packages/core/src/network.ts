import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  type xdr,
} from '@stellar/stellar-sdk'

/** Any account works as the source of a simulation. */
const READ_SOURCE = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'

/**
 * Yield keeps growing between simulation and execution, which can cost a few
 * more instructions than simulated. Without this margin such calls fail.
 */
const EXTRA_INSTRUCTIONS = 2_000_000

/**
 * Set aside for rent, in stroops. Contracts share ledger entries whose storage
 * is renewed by whoever comes by when it is due. That can happen between
 * simulation and execution, and the call then fails. What is not used is returned.
 */
export const RENT_RESERVE = 500_000n

/** Highest inclusion fee offered, in stroops. Testnet is often congested. */
const MAX_INCLUSION_FEE = '5000000'

export type Network = {
  /** The MPP network id. */
  id: 'stellar:testnet' | 'stellar:pubnet'
  rpcUrl: string
  passphrase: string
}

export const testnet: Network = {
  id: 'stellar:testnet',
  rpcUrl: 'https://soroban-testnet.stellar.org',
  passphrase: Networks.TESTNET,
}

/** Signs transactions: a keypair on a server, or a wallet in a browser. */
export type Signer = {
  address: string
  sign: (transactionXdr: string) => Promise<string>
}

export function keypairSigner(secret: string, network: Network = testnet): Signer {
  const keypair = Keypair.fromSecret(secret)
  return {
    address: keypair.publicKey(),
    async sign(transactionXdr) {
      const transaction = TransactionBuilder.fromXDR(transactionXdr, network.passphrase)
      transaction.sign(keypair)
      return transaction.toXDR()
    },
  }
}

/** A contract rejected the call. `code` is its error number. */
export class ContractError extends Error {
  code: number | undefined

  constructor(message: string) {
    super(message)
    this.name = 'ContractError'
    const code = /Error\(Contract, #(\d+)\)/.exec(message)?.[1]
    this.code = code === undefined ? undefined : Number(code)
  }
}

export const arg = {
  address: (value: string) => Address.fromString(value).toScVal(),
  addresses: (values: string[]) => nativeToScVal(values.map((value) => Address.fromString(value))),
  i128: (value: bigint) => nativeToScVal(value, { type: 'i128' }),
  u32: (value: number) => nativeToScVal(value, { type: 'u32' }),
  bool: (value: boolean) => nativeToScVal(value),
  bytes: (value: Uint8Array) => nativeToScVal(value, { type: 'bytes' }),
}

function build(source: Account, contract: string, method: string, args: xdr.ScVal[], network: Network) {
  return new TransactionBuilder(source, { fee: MAX_INCLUSION_FEE, networkPassphrase: network.passphrase })
    .addOperation(new Contract(contract).call(method, ...args))
    .setTimeout(120)
    .build()
}

/** Public RPC servers often refuse a request for a moment. Only for calls that change nothing. */
export async function retry<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request()
    } catch (error) {
      if (attempt === 4) throw error
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** (attempt - 1)))
    }
  }
}

async function simulate(server: rpc.Server, transaction: ReturnType<typeof build>) {
  const simulation = await retry(() =>
    server.simulateTransaction(transaction, { cpuInstructions: EXTRA_INSTRUCTIONS }),
  )
  if (!rpc.Api.isSimulationSuccess(simulation)) throw new ContractError(simulation.error)
  return simulation
}

/** Adds the simulated resources to a call, with room for rent that falls due in the meantime. */
export function prepare(draft: ReturnType<typeof build>, simulation: rpc.Api.SimulateTransactionSuccessResponse) {
  const fee = String(BigInt(simulation.minResourceFee) + RENT_RESERVE)
  simulation.transactionData.setResourceFee(fee)
  return rpc.assembleTransaction(draft, { ...simulation, minResourceFee: fee }).build()
}

/** Runs a contract call without sending it. */
export async function read<T>(network: Network, contract: string, method: string, args: xdr.ScVal[] = []): Promise<T> {
  const server = new rpc.Server(network.rpcUrl)
  const simulation = await simulate(server, build(new Account(READ_SOURCE, '0'), contract, method, args, network))
  return scValToNative(simulation.result!.retval) as T
}

/** Transactions from one account must be sent one after another. */
const queues = new Map<string, Promise<unknown>>()

export type Sent<T> = { value: T; hash: string }

/** Sends a contract call and waits until it is on the ledger. */
export function send<T>(
  network: Network,
  signer: Signer,
  contract: string,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<Sent<T>> {
  const previous = queues.get(signer.address) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(() => sendNow<T>(network, signer, contract, method, args))
  queues.set(signer.address, next)
  return next
}

async function sendNow<T>(
  network: Network,
  signer: Signer,
  contract: string,
  method: string,
  args: xdr.ScVal[],
): Promise<Sent<T>> {
  const server = new rpc.Server(network.rpcUrl)
  const draft = build(await retry(() => server.getAccount(signer.address)), contract, method, args, network)
  const prepared = prepare(draft, await simulate(server, draft))
  const signed = TransactionBuilder.fromXDR(await signer.sign(prepared.toXDR()), network.passphrase)
  const { status, hash } = await server.sendTransaction(signed)
  if (status !== 'PENDING' && status !== 'DUPLICATE') throw new Error(`${method} was not accepted: ${status} ${hash}`)
  const result = await retry(() => server.pollTransaction(hash, { attempts: 60 }))
  if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new ContractError(`${method} failed on the ledger: ${result.status} ${hash}`)
  }
  return { value: (result.returnValue && scValToNative(result.returnValue)) as T, hash }
}
