/** Helpers to set up throwaway testnet accounts for the demo. */
import { readFileSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { arg, keypairSigner, read, send, testnet, type Signer } from '@nibble/core'
import { Asset, Keypair, Operation, Transaction, TransactionBuilder, rpc, type FeeBumpTransaction } from '@stellar/stellar-sdk'

export type Deployment = {
  factory: string
  platform: string
  blend: { strategy: string; token: string; asset: string; pool: string; vault?: string }
  demo: { strategy: string; token: string; asset: string; faucet: string }
}

export const deployment: Deployment = JSON.parse(
  readFileSync(new URL('../deployments/testnet.json', import.meta.url), 'utf8'),
)

export type Account = { address: string; secret: string; signer: Signer }

/** Creates an account that friendbot pays for. */
export async function createAccount(): Promise<Account> {
  const keypair = Keypair.random()
  const server = new rpc.Server(testnet.rpcUrl)
  for (let attempt = 1; ; attempt++) {
    try {
      await server.fundAddress(keypair.publicKey())
      break
    } catch (error) {
      if (attempt === 4) throw new Error('Friendbot did not fund an account. Try again in a minute.', { cause: error })
      await sleep(attempt * 2_000)
    }
  }
  return accountFrom(keypair.secret())
}

export function accountFrom(secret: string): Account {
  const signer = keypairSigner(secret)
  return { address: signer.address, secret, signer }
}

/** Lets an account hold the demo token. */
export async function trustDemoToken(account: Account): Promise<void> {
  const [code, issuer] = deployment.demo.asset.split(':')
  await perform(account, Operation.changeTrust({ asset: new Asset(code!, issuer!) }))
}

/** Signs and sends one classic operation. */
async function perform(account: Account, operation: ReturnType<typeof Operation.payment>): Promise<void> {
  const transaction = new TransactionBuilder(await new rpc.Server(testnet.rpcUrl).getAccount(account.address), {
    fee: '1000000',
    networkPassphrase: testnet.passphrase,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build()
  await submit(account, transaction)
}

async function submit(account: Account, transaction: Transaction | FeeBumpTransaction): Promise<void> {
  const server = new rpc.Server(testnet.rpcUrl)
  transaction.sign(Keypair.fromSecret(account.secret))
  const { hash, status } = await server.sendTransaction(transaction)
  if (status === 'ERROR') throw new Error(`Testnet refused transaction ${hash}`)
  const result = await server.pollTransaction(hash, { attempts: 60 })
  if (result.status !== 'SUCCESS') throw new Error(`Transaction ${hash} did not succeed: ${result.status}`)
}

/** How much of a token an account holds. */
export function balanceOf(token: string, holder: string): Promise<bigint> {
  return read<bigint>(testnet, token, 'balance', [arg.address(holder)])
}

export async function getDemoTokens(account: Account, amount: bigint): Promise<void> {
  await send(testnet, account.signer, deployment.demo.faucet, 'drip', [arg.address(account.address), arg.i128(amount)])
}

/** The faucet of Blend's own testnet app. It pays every account once. */
const BLEND_FAUCET = 'https://ewqw4hx7oa.execute-api.us-east-1.amazonaws.com/getAssets'
const BLEND_DRIP = 1_000

/** Fetches Blend's test USDC with every account and sends all of it to one of them, or to someone else. */
export async function getBlendTokens(accounts: Account[], receiver: string): Promise<void> {
  // One at a time, because all payouts come from the same faucet account.
  for (const account of accounts) await claimBlendTokens(account)
  const [code, issuer] = deployment.blend.asset.split(':')
  const payment = Operation.payment({ destination: receiver, asset: new Asset(code!, issuer!), amount: String(BLEND_DRIP) })
  await Promise.all(accounts.filter(({ address }) => address !== receiver).map((account) => perform(account, payment)))
}

async function claimBlendTokens(account: Account): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${BLEND_FAUCET}?userId=${account.address}`, { signal: AbortSignal.timeout(20_000) })
      if (!response.ok) throw new Error(`The faucet answered ${response.status}`)
      const transaction = TransactionBuilder.fromXDR((await response.text()).trim().replaceAll('"', ''), testnet.passphrase)
      checkPayout(transaction, account.address)
      transaction.sign(Keypair.fromSecret(account.secret))
      // The faucet offers a low fee, which gets stuck when testnet is busy.
      await submit(account, TransactionBuilder.buildFeeBumpTransaction(account.address, '1000000', transaction, testnet.passphrase))
      return
    } catch (error) {
      if (attempt === 4) throw new Error("Blend's faucet did not pay", { cause: error })
      await sleep(attempt * 2_000)
    }
  }
}

/** The faucet writes the transaction, so sign nothing but payments to us and the trustlines they need. */
function checkPayout(transaction: Transaction | FeeBumpTransaction, receiver: string): asserts transaction is Transaction {
  const safe =
    transaction instanceof Transaction &&
    transaction.source !== receiver &&
    transaction.operations.every(
      (operation) =>
        operation.type === 'changeTrust' ||
        (operation.type === 'payment' && operation.source !== receiver && operation.destination === receiver),
    )
  if (!safe) throw new Error('The faucet sent an unexpected transaction')
}

/** Serves an app and returns its address. Without a port, it takes a free one. */
export function listen(app: { fetch: (request: Request) => Response | Promise<Response> }, port = 0, hostname = '127.0.0.1') {
  return new Promise<{ url: string; stop: () => void }>((resolve, reject) => {
    const server = serve({ fetch: app.fetch, port, hostname }, (info) =>
      resolve({ url: `http://127.0.0.1:${info.port}`, stop: () => server.close() }),
    )
    server.once('error', reject)
  })
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function explorer(kind: 'tx' | 'contract', id: string): string {
  return `https://stellar.expert/explorer/testnet/${kind}/${id}`
}
