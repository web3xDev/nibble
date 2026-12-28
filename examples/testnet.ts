/** Helpers to set up throwaway testnet accounts for the demo. */
import { readFileSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { arg, keypairSigner, send, testnet, type Signer } from '@nibble/core'
import { Asset, Keypair, Operation, TransactionBuilder, rpc } from '@stellar/stellar-sdk'

export type Deployment = {
  factory: string
  platform: string
  blend: { strategy: string; token: string; pool: string; vault?: string }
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
  const server = new rpc.Server(testnet.rpcUrl)
  const transaction = new TransactionBuilder(await server.getAccount(account.address), {
    fee: '1000000',
    networkPassphrase: testnet.passphrase,
  })
    .addOperation(Operation.changeTrust({ asset: new Asset(code!, issuer!) }))
    .setTimeout(60)
    .build()
  transaction.sign(Keypair.fromSecret(account.secret))
  const { hash } = await server.sendTransaction(transaction)
  const result = await server.pollTransaction(hash, { attempts: 60 })
  if (result.status !== 'SUCCESS') throw new Error(`Could not add the demo token: ${result.status} ${hash}`)
}

export async function getDemoTokens(account: Account, amount: bigint): Promise<void> {
  await send(testnet, account.signer, deployment.demo.faucet, 'drip', [arg.address(account.address), arg.i128(amount)])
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
