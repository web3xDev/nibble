/**
 * Keeps a demo running on testnet: a vault with simulated yield, three agents
 * that buy live prices, the price service, and the website that shows them.
 * The first start creates the accounts and the vault. Later starts reuse them.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { BudgetExhaustedError, connectAgent } from '@nibble/agent'
import { Vault, createVault, toUnits } from '@nibble/core'
import { sqliteStore } from '@nibble/core/store'
import { PAIRS, PRICE, createPriceService } from '@nibble/prices'
import { accountFrom, createAccount, deployment, explorer, getDemoTokens, listen, sleep, trustDemoToken } from './testnet.ts'

/** How often each agent buys a price, and what its owner allows it. */
const AGENTS = [
  // Buys often enough to reach its limit every day, which shows the panel's warning.
  { name: 'Trader', weightBps: 4_500, dailyLimit: '1', everyMs: 5_000 },
  { name: 'Researcher', weightBps: 3_500, dailyLimit: '20', everyMs: 9_000 },
  { name: 'Scout', weightBps: 2_000, dailyLimit: '20', everyMs: 13_000 },
]
const PRINCIPAL = toUnits('50000')
const RETRY_MS = 60_000

type State = { vault: string; owner: string; shop: string; challengeSecret: string; agents: string[] }

const root = fileURLToPath(new URL('..', import.meta.url))
/** Holds the secret keys of the demo accounts, so it is never committed. */
const directory = process.env.NIBBLE_LIVE_DIR ?? join(root, '.keys/live')
const port = Number(process.env.PORT ?? 8787)
const site = join(root, 'apps/web/dist')

const state = await loadState()
const shop = accountFrom(state.shop)
const agents = AGENTS.map((agent, i) => ({ ...agent, account: accountFrom(state.agents[i]!) }))

const { app: priceService, merchant } = createPriceService({
  secret: shop.secret,
  token: deployment.demo.token,
  store: sqliteStore(join(directory, 'shop.db')),
  challengeSecret: state.challengeSecret,
})
const app = new Hono()
app.get('/demo', (c) =>
  c.json({
    vault: state.vault,
    agents: agents.map(({ name, account }) => ({ name, address: account.address })),
    merchant: { name: 'Nibble Prices', address: shop.address, price: PRICE },
  }),
)
app.get('/app', (c) => c.redirect('/app/'))
// The site comes first, so `/` is the landing page. Everything else goes to the price service.
if (existsSync(site)) app.use(serveStatic({ root: site }))
app.route('/', priceService)
await merchant.start()
const server = await listen(app, port, process.env.HOST)

console.log(`Vault  ${explorer('contract', state.vault)}`)
if (existsSync(site)) console.log(`Site   ${server.url}/\nPanel  ${server.url}/app/`)
for (const agent of agents) void shopForever(agent)

// In a container this is the first process, which ignores SIGTERM unless it is handled.
process.once('SIGTERM', () => process.exit(0))

async function shopForever({ name, account, everyMs }: (typeof agents)[number]): Promise<never> {
  const agent = connectAgent({
    vault: state.vault,
    secret: account.secret,
    maxPrice: PRICE,
    merchants: { [server.url]: shop.address },
    store: sqliteStore(join(directory, `${name.toLowerCase()}.db`)),
  })
  let resting = false
  for (let i = 0; ; i++) {
    try {
      const response = await agent.fetch(`${server.url}/v1/prices/${PAIRS[i % PAIRS.length]}`)
      if (!response.ok) throw new Error(`The price service answered ${response.status}`)
      resting = false
      // A little irregular, like real use.
      await sleep(everyMs * (0.7 + Math.random() * 0.6))
    } catch (error) {
      // Out of budget, stopped by its owner, or testnet is busy: try again later.
      if (!resting) console.log(`${name} waits: ${error instanceof Error ? error.message : String(error)}`)
      resting = true
      await sleep(error instanceof BudgetExhaustedError ? RETRY_MS : RETRY_MS / 6)
    }
  }
}

async function loadState(): Promise<State> {
  const file = join(directory, 'state.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as State

  console.log('Creating five testnet accounts and a vault. This takes about a minute.')
  const [owner, seller, ...buyers] = await Promise.all([createAccount(), createAccount(), ...AGENTS.map(createAccount)])
  await Promise.all([owner!, seller!].map(trustDemoToken))
  await getDemoTokens(owner!, PRINCIPAL)
  const { strategy, token } = deployment.demo
  const { signer } = owner!
  const vault = new Vault((await createVault({ factory: deployment.factory, token, strategy, signer })).value, { signer })
  await vault.deposit(PRINCIPAL)
  for (const [i, { weightBps, dailyLimit }] of AGENTS.entries()) {
    await vault.addAgent(buyers[i]!.address, { weightBps, dailyLimit: toUnits(dailyLimit), merchants: [seller!.address] })
  }
  const created: State = {
    vault: vault.address,
    owner: owner!.secret,
    shop: seller!.secret,
    challengeSecret: crypto.randomUUID() + crypto.randomUUID(),
    agents: buyers.map(({ secret }) => secret),
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  writeFileSync(file, JSON.stringify(created, null, 2), { mode: 0o600 })
  return created
}
