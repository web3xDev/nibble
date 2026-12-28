import { StellarWalletsKit } from '@creit.tech/stellar-wallets-kit/sdk'
import { LocalStorageKeys, Networks } from '@creit.tech/stellar-wallets-kit/types'
import { AlbedoModule } from '@creit.tech/stellar-wallets-kit/modules/albedo'
import { LobstrModule } from '@creit.tech/stellar-wallets-kit/modules/lobstr'
import { VARIAL_ID, VarialModule } from '@creit.tech/stellar-wallets-kit/modules/varial'
import { xBullModule } from '@creit.tech/stellar-wallets-kit/modules/xbull'
import { arg, read, send, testnet, type Signer } from '@nibble/core'
import { Asset, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative } from '@stellar/stellar-sdk'
import { factory, testAssets } from './deployment.ts'

/** The faucet hands out at most this much at a time. */
export const FAUCET_AMOUNT = 500_000_000_000n

const LEDGERS_PER_DAY = 17_280
const server = new rpc.Server(testnet.rpcUrl)

StellarWalletsKit.init({
  network: Networks.TESTNET,
  modules: [new VarialModule(), new xBullModule(), new LobstrModule(), new AlbedoModule()],
})

/** Lets the user pick a wallet. Returns null when they close the picker. */
export async function connect(): Promise<Signer | null> {
  let address: string
  try {
    address = (await StellarWalletsKit.authModal()).address
  } catch (error) {
    if ((error as { code?: number }).code === -1) return null
    throw error
  }
  return signerFor(address)
}

/** A wallet was connected when this browser last showed the app. */
export const wasConnected = () => !!localStorage.getItem(LocalStorageKeys.activeAddress)

/** Connects the wallet from the last visit again, without asking. Returns null if that does not work. */
export async function reconnect(): Promise<Signer | null> {
  try {
    const { address } = await StellarWalletsKit.getAddress()
    const wallet = StellarWalletsKit.selectedModule
    // Varial can quietly tell that another account was chosen since. The others would open a window.
    const current = wallet.productId === VARIAL_ID ? await wallet.getAddress({ skipRequestAccess: true }).catch(() => null) : null
    return await signerFor(current?.address || address)
  } catch {
    return null
  }
}

async function signerFor(address: string): Promise<Signer> {
  // Not every wallet can tell its network. Those that can must be on testnet.
  const network = await StellarWalletsKit.getNetwork().catch(() => null)
  if (network && network.networkPassphrase !== testnet.passphrase) {
    await StellarWalletsKit.disconnect().catch(() => {})
    throw new Error('Switch your wallet to testnet and connect again.')
  }
  return {
    address,
    async sign(transactionXdr) {
      const options = { networkPassphrase: testnet.passphrase, address }
      return (await StellarWalletsKit.signTransaction(transactionXdr, options)).signedTxXdr
    },
  }
}

export async function disconnect(): Promise<void> {
  await StellarWalletsKit.disconnect().catch(() => {})
}

export type Funds = {
  /** The account exists on testnet, so it can pay fees. */
  exists: boolean
  /** Null when the account cannot hold the token yet. */
  balance: bigint | null
}

export async function loadFunds(address: string): Promise<Funds> {
  const exists = await server.getAccount(address).then(
    () => true,
    () => false,
  )
  if (!exists) return { exists, balance: null }
  const balance = await read<bigint>(testnet, testAssets.token, 'balance', [arg.address(address)]).catch(() => null)
  return { exists, balance }
}

/** Funds the account with XLM if needed, then gives it test tokens. */
export async function getTestTokens(signer: Signer): Promise<{ hash: string }> {
  const funds = await loadFunds(signer.address)
  if (!funds.exists) await server.fundAddress(signer.address)
  if (funds.balance === null) await trustTestToken(signer)
  const args = [arg.address(signer.address), arg.i128(FAUCET_AMOUNT)]
  return send(testnet, signer, testAssets.faucet, 'drip', args)
}

/** Makes a testnet account for an agent, with XLM for its fees. The secret key never leaves this page. */
export async function createAgentAccount(): Promise<{ address: string; secret: string }> {
  const key = Keypair.random()
  await server.fundAddress(key.publicKey())
  return { address: key.publicKey(), secret: key.secret() }
}

async function trustTestToken(signer: Signer): Promise<void> {
  const [code, issuer] = testAssets.asset.split(':')
  const transaction = new TransactionBuilder(await server.getAccount(signer.address), {
    fee: '1000000',
    networkPassphrase: testnet.passphrase,
  })
    .addOperation(Operation.changeTrust({ asset: new Asset(code!, issuer!) }))
    .setTimeout(120)
    .build()
  const signed = TransactionBuilder.fromXDR(await signer.sign(transaction.toXDR()), testnet.passphrase)
  const { hash } = await server.sendTransaction(signed)
  const { status } = await server.pollTransaction(hash, { attempts: 60 })
  if (status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`Could not add the test token: ${status}`)
}

const storageKey = (owner: string) => `nibble.vaults.${owner}`

export function rememberVault(owner: string, vault: string): void {
  const known = JSON.parse(localStorage.getItem(storageKey(owner)) ?? '[]') as string[]
  localStorage.setItem(storageKey(owner), JSON.stringify([vault, ...known.filter((other) => other !== vault)]))
}

/** The owner's newest vault: one opened in this browser, or else one created in the last days. */
export async function findVault(owner: string): Promise<string | undefined> {
  const known = JSON.parse(localStorage.getItem(storageKey(owner)) ?? '[]') as string[]
  return known[0] ?? (await recentVaults(owner).catch(() => []))[0]
}

/** Public RPC servers keep events for about a week. */
async function recentVaults(owner: string): Promise<string[]> {
  const topics = [[nativeToScVal('vault_created', { type: 'symbol' }).toXDR('base64'), arg.address(owner).toXDR('base64')]]
  const filters: rpc.Api.EventFilter[] = [{ type: 'contract', contractIds: [factory], topics }]
  const { sequence } = await server.getLatestLedger()
  const { oldestLedger } = await server.getHealth()
  const found: string[] = []
  let page = await server.getEvents({ startLedger: Math.max(oldestLedger + 100, sequence - 7 * LEDGERS_PER_DAY), filters })
  for (let i = 0; i < 30; i++) {
    for (const event of page.events) found.unshift((scValToNative(event.value) as { vault: string }).vault)
    // A page covers a limited range of ledgers, so an empty one is not the end.
    if (!page.cursor || Number(BigInt(page.cursor.split('-')[0]!) >> 32n) >= sequence) break
    page = await server.getEvents({ cursor: page.cursor, filters })
  }
  return found
}
