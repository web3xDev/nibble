/**
 * Keeps a demo running on testnet: a vault that lends its principal out on Blend,
 * three agents that buy live prices, the price service, and the website that shows
 * them. The first start creates the accounts and the vault. Later starts reuse them.
 *
 * With NIBBLE_YIELD=simulated, or when Blend's faucet does not pay, the vault earns
 * simulated yield instead. Each kind keeps its own accounts and vault.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { BudgetExhaustedError, connectAgent } from '@nibble/agent'
import { Vault, createVault, fromUnits, toUnits } from '@nibble/core'
import { sqliteStore } from '@nibble/core/store'
import { PAIRS, PRICE, createPriceService } from '@nibble/prices'
import {
  accountFrom,
  balanceOf,
  createAccount,
  deployment,
  explorer,
  getBlendTokens,
  getDemoTokens,
  listen,
  sleep,
  trustDemoToken,
} from './testnet.ts'

/**
 * How often each agent buys a price, and what its owner allows it. Together they
 * spend less than Blend pays on testnet, so their budgets grow.
 */
const AGENTS = [
  // Buys often enough to reach its limit every day, which shows the panel's warning.
  { name: 'Trader', weightBps: 4_500, dailyLimit: '1.5', everyMs: 45_000 },
  { name: 'Researcher', weightBps: 3_500, dailyLimit: '5', everyMs: 70_000 },
  { name: 'Scout', weightBps: 2_000, dailyLimit: '5', everyMs: 110_000 },
]
/** Much more would earn little: the more a Blend pool holds, the lower its rate. */
const BLEND_PRINCIPAL = toUnits('30000')
const SIMULATED_PRINCIPAL = toUnits('50000')
const RETRY_MS = 60_000
/** An agent closes its channel after 25 payments, so the shop collects them in one transaction on Stellar. */
const CHANNEL_SIZE = toUnits(PRICE) * 25n

type Source = 'blend' | 'demo'
type State = { vault: string; owner: string; shop: string; challengeSecret: string; agents: string[] }

const root = fileURLToPath(new URL('..', import.meta.url))
/** Holds the secret keys of the demo accounts, so it is never committed. */
const base = process.env.NIBBLE_LIVE_DIR ?? join(root, '.keys/live')
const directoryOf = (source: Source) => (source === 'blend' ? join(base, 'blend') : base)
const port = Number(process.env.PORT ?? 8787)
const site = join(root, 'apps/web/dist')

const { source, state } = await start()
const directory = directoryOf(source)
const shop = accountFrom(state.shop)
const agents = AGENTS.map((agent, i) => ({ ...agent, account: accountFrom(state.agents[i]!) }))

const { app: priceService, merchant } = createPriceService({
  secret: shop.secret,
  token: deployment[source].token,
  // Vaults opened in the app hold the demo token. Their agents buy here too.
  alsoAccept: [deployment.demo.token],
  store: sqliteStore(join(directory, 'shop.db')),
  challengeSecret: state.challengeSecret,
})
const app = new Hono()
app.get('/demo', (c) =>
  c.json({
    vault: state.vault,
    agents: agents.map(({ name, account }) => ({ name, address: account.address })),
    merchant: { name: 'Crypto price API (demo)', address: shop.address, price: PRICE },
  }),
)
app.get('/app', (c) => c.redirect('/app/'))
// The site comes first, so `/` is the landing page. Everything else goes to the price service.
// Agents read this file, so it has to arrive as text.
app.use('/skill.md', async (c, next) => {
  await next()
  c.header('Content-Type', 'text/markdown; charset=utf-8')
})
if (existsSync(site)) app.use(serveStatic({ root: site }))
app.route('/', priceService)
await merchant.start()
const server = await listen(app, port, process.env.HOST)

console.log(`Yield  ${source === 'blend' ? 'from Blend on testnet' : 'simulated'}`)
console.log(`Vault  ${explorer('contract', state.vault)}`)
if (existsSync(site)) console.log(`Site   ${server.url}/\nPanel  ${server.url}/app/`)
for (const agent of agents) void shopForever(agent)
if (source === 'blend') void growPrincipal()

// In a container this is the first process, which ignores SIGTERM unless it is handled.
process.once('SIGTERM', () => process.exit(0))

async function shopForever({ name, account, everyMs }: (typeof agents)[number]): Promise<never> {
  const agent = connectAgent({
    vault: state.vault,
    secret: account.secret,
    maxPrice: PRICE,
    // Exactly what the payments need. Money that comes back still counts towards the daily limit.
    channelSize: fromUnits(CHANNEL_SIZE),
    merchants: { [server.url]: shop.address },
    store: sqliteStore(join(directory, `${name.toLowerCase()}.db`)),
  })
  let resting = false
  for (let i = 0; ; i++) {
    try {
      const response = await agent.fetch(`${server.url}/v1/prices/${PAIRS[i % PAIRS.length]}`)
      if (!response.ok) throw new Error(`The price service answered ${response.status}`)
      resting = false
      // The shop knows what the channel holds, also after a restart.
      const channel = (await merchant.channels()).find(({ key }) => key === account.address)
      if (channel && toUnits(channel.signed) >= CHANNEL_SIZE) await agent.close(server.url)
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

/** Blend's faucet pays little per account, so more accounts fetch the rest while the demo runs. */
async function growPrincipal(): Promise<void> {
  const owner = accountFrom(state.owner)
  const vault = new Vault(state.vault, { signer: owner.signer })
  for (;;) {
    try {
      // Also picks up what an earlier start fetched but could not deposit.
      const held = await balanceOf(deployment.blend.token, owner.address)
      if (held > 0n) await vault.deposit(held)
      const { principal } = await vault.state()
      if (principal >= BLEND_PRINCIPAL) return
      await getBlendTokens(await Promise.all(Array.from({ length: 5 }, createAccount)), owner.address)
    } catch (error) {
      console.error('Could not add to the principal. Trying again later.', error)
      await sleep(10 * RETRY_MS)
    }
  }
}

async function start(): Promise<{ source: Source; state: State }> {
  if (process.env.NIBBLE_YIELD !== 'simulated') {
    try {
      return { source: 'blend', state: await loadState('blend') }
    } catch (error) {
      console.error('Could not open a vault on Blend, so this demo simulates its yield.', error)
    }
  }
  return { source: 'demo', state: await loadState('demo') }
}

async function loadState(source: Source): Promise<State> {
  const directory = directoryOf(source)
  const file = join(directory, 'state.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as State

  console.log('Creating five testnet accounts and a vault. This takes a minute or two.')
  const [owner, seller, ...buyers] = await Promise.all([createAccount(), createAccount(), ...AGENTS.map(createAccount)])
  await Promise.all([owner!, seller!].map(trustDemoToken))
  if (source === 'blend') {
    await getBlendTokens([owner!, seller!, ...buyers], owner!.address)
  } else {
    await getDemoTokens(owner!, SIMULATED_PRINCIPAL)
  }
  const { strategy, token } = deployment[source]
  const { signer } = owner!
  const vault = new Vault((await createVault({ factory: deployment.factory, token, strategy, signer })).value, { signer })
  await vault.deposit(await balanceOf(token, owner!.address))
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
