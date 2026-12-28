import { Contract, StrKey, rpc, scValToNative } from '@stellar/stellar-sdk'
import { arg, read, retry, type Network } from './network.ts'

/** Build of Stellar's one-way-channel contract that Nibble vaults deploy. */
export const CHANNEL_WASM_HASH = '53d78c2ea887f6dbe2d5f59b0ca2be06d4618a38f9b326b354345b52471602af'

export type ChannelState = {
  wasmHash: string
  token: string
  /** Who funded the channel and receives refunds. For Nibble, the vault. */
  funder: string
  recipient: string
  /** Public key (G...) that signs payments. */
  key: string
  /** Ledgers the recipient has to collect after a one-sided close. */
  refundWait: number
  withdrawn: bigint
  /** Everything ever paid in and not refunded: the most that can be signed. */
  deposit: bigint
  closing: boolean
  closed: boolean
}

/** Reads a channel, or returns null when the address is not a contract. */
export async function readChannel(network: Network, address: string): Promise<ChannelState | null> {
  if (!StrKey.isValidContract(address)) return null
  const server = new rpc.Server(network.rpcUrl)
  const { entries, latestLedger } = await retry(() =>
    server.getLedgerEntries(new Contract(address).getFootprint()),
  )
  const entry = entries[0]?.val
  if (entry?.type !== 'contractData' || entry.contractData.val.type !== 'scvContractInstance') return null
  const { executable, storage } = entry.contractData.val.instance
  if (executable.type !== 'contractExecutableWasm') return null

  const values = new Map<string, unknown>()
  for (const { key, val } of storage ?? []) {
    const name: unknown = scValToNative(key)
    if (Array.isArray(name) && name.length === 1) values.set(String(name[0]), scValToNative(val))
  }
  const wasmHash = Buffer.from(executable.wasmHash.toBytes()).toString('hex')
  const [token, funder, recipient, key] = ['Token', 'From', 'To', 'CommitmentKey'].map((name) => values.get(name))
  // The code is not checked here, so the storage of a stranger's contract can hold anything.
  if (typeof token !== 'string' || typeof funder !== 'string' || typeof recipient !== 'string') return null
  if (!(key instanceof Uint8Array) || key.length !== 32) return null

  const withdrawn = BigInt((values.get('WithdrawnAmount') as bigint | undefined) ?? 0n)
  const balance = await read<bigint>(network, token, 'balance', [arg.address(address)])
  const closesAt = values.get('CloseEffectiveAtLedger') as number | undefined
  return {
    wasmHash,
    token,
    funder,
    recipient,
    key: StrKey.encodeEd25519PublicKey(Buffer.from(key)),
    refundWait: Number(values.get('RefundWaitingPeriod') ?? 0),
    withdrawn,
    deposit: withdrawn + balance,
    closing: closesAt !== undefined,
    closed: closesAt !== undefined && latestLedger >= closesAt,
  }
}

/** What an agent signs to ask a merchant to close a channel now. */
export function closeRequestMessage(channel: string, timestamp: number): Buffer {
  return Buffer.from(`nibble:close:${channel}:${timestamp}`)
}

