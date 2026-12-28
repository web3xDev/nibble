/**
 * The whole story on testnet, with fresh accounts: a vault earns yield, two
 * agents pay for live prices with it, and a stolen agent key gets nowhere.
 */
import { BudgetExhaustedError, connectAgent, type Agent, type AgentEvent } from '@nibble/agent'
import { ContractError, Vault, VaultErrorCode, createVault, fromUnits, toUnits } from '@nibble/core'
import { sqliteStore } from '@nibble/core/store'
import { createPriceService } from '@nibble/prices'
import { createAccount, deployment, explorer, getDemoTokens, listen, sleep, trustDemoToken, type Account } from './testnet.ts'

const PRINCIPAL = toUnits('50000')

const bold = (text: string) => `\x1b[1m${text}\x1b[0m`
const dim = (text: string) => `\x1b[2m${text}\x1b[0m`
const green = (text: string) => `\x1b[32m${text}\x1b[0m`
const heading = (text: string) => console.log(`\n${bold(text)}`)

heading('1. Setup')
console.log(dim('Creating five testnet accounts and a vault. This takes about a minute.'))
const [owner, shop, scout, trader, thief] = await Promise.all([
  createAccount(),
  createAccount(),
  createAccount(),
  createAccount(),
  createAccount(),
])
await Promise.all([owner, shop, thief].map(trustDemoToken))
await getDemoTokens(owner, PRINCIPAL)

const { strategy, token } = deployment.demo
const created = await createVault({ factory: deployment.factory, token, strategy, signer: owner.signer })
const vault = new Vault(created.value, { signer: owner.signer })
await vault.deposit(PRINCIPAL)
await vault.addAgent(scout.address, { weightBps: 6_000, dailyLimit: toUnits('5'), merchants: [shop.address] })
await vault.addAgent(trader.address, { weightBps: 4_000, dailyLimit: toUnits('0.02'), merchants: [shop.address] })
console.log(`Vault      ${explorer('contract', vault.address)}`)
console.log(`Principal  ${fromUnits(PRINCIPAL)} tUSDC, from the owner`)
console.log(`Yield      ${dim('SIMULATED: 4% a year, sped up 300 times')}`)

const { app, merchant } = createPriceService({
  secret: shop.secret,
  token,
  store: sqliteStore(':memory:'),
  challengeSecret: crypto.randomUUID() + crypto.randomUUID(),
})
await merchant.start()
const shopServer = await listen(app)

heading('2. The vault earns')
for (let i = 0; i < 4; i++) {
  await sleep(5_000)
  const [state, agents] = await Promise.all([vault.state(), vault.agents()])
  const credit = (account: Account) => fromUnits(agents.find((a) => a.address === account.address)!.credit)
  console.log(`Yield ${fromUnits(state.totalYield)}  scout can spend ${credit(scout)}, trader ${credit(trader)}`)
}

heading('3. Two agents pay for live prices, 0.001 tUSDC each')
const scoutAgent = connect('scout ', scout)
const traderAgent = connect('trader', trader)
await Promise.all([
  buyQuotes('scout ', scoutAgent, 'BTC-USD', 60),
  // Its daily limit covers only 20 quotes, so it has to stop early.
  buyQuotes('trader', traderAgent, 'ETH-USD', 60),
])

heading('4. A thief steals the scout agent’s key')
const stolen = new Vault(vault.address, { signer: scout.signer })
const channel = (await vault.findChannel(scout.address, shop.address))!
await attack('Withdraw the principal', undefined, () => stolen.withdraw(PRINCIPAL))
const { MerchantNotAllowed, InsufficientCredit } = VaultErrorCode
await attack('Pay its own address', MerchantNotAllowed, () => stolen.openChannel(scout.address, thief.address, toUnits('0.01')))
await attack('Spend 100 at the approved shop', InsufficientCredit, () => stolen.topUp(channel, toUnits('100')))

heading('5. Closing up')
for (const [name, agent] of [['scout ', scoutAgent], ['trader', traderAgent]] as const) {
  console.log(`${name} paid ${agent.spent} and got ${await agent.close(shopServer.url)} back`)
}
const { value: returned, hash } = await vault.withdraw(PRINCIPAL)
console.log(`Owner withdrew ${green(fromUnits(returned))} of ${fromUnits(PRINCIPAL)} tUSDC  ${dim(explorer('tx', hash))}`)
console.log(returned === PRINCIPAL ? green('\nThe agents nibbled the yield. Never the principal.') : '\nPrincipal is missing!')

merchant.stop()
shopServer.stop()
process.exit(returned === PRINCIPAL ? 0 : 1)

function connect(name: string, account: Account): Agent {
  const merchants = { [shopServer.url]: shop.address }
  const onEvent = (event: AgentEvent) => {
    if (event.type === 'channel_opened') {
      console.log(`${name} opened a channel with ${event.amount}  ${dim(explorer('tx', event.hash))}`)
    }
  }
  return connectAgent({ vault: vault.address, secret: account.secret, maxPrice: '0.001', merchants, onEvent })
}

async function buyQuotes(name: string, agent: Agent, pair: string, count: number): Promise<void> {
  try {
    for (let i = 1; i <= count; i++) {
      const response = await agent.fetch(`${shopServer.url}/v1/prices/${pair}`)
      if (!response.ok) throw new Error(`The price service answered ${response.status}: ${await response.text()}`)
      const { price } = (await response.json()) as { price: string }
      if (i % 10 === 0) console.log(`${name} ${pair} ${price}  ${i} quotes, ${agent.spent} paid`)
      await sleep(100)
    }
  } catch (error) {
    if (!(error instanceof BudgetExhaustedError)) throw error
    console.log(`${name} stopped: ${error.message}`)
  }
}

/** Only the expected refusal counts as blocked. A missing owner signature has no error code. */
async function attack(description: string, expected: number | undefined, attempt: () => Promise<unknown>): Promise<void> {
  try {
    await attempt()
  } catch (error) {
    if (!(error instanceof ContractError) || error.code !== expected) throw error
    const hash = /[0-9a-f]{64}$/.exec(error.message)?.[0]
    const reason = Object.entries(VaultErrorCode).find(([, code]) => code === error.code)?.[0]
    const proof = hash ? `failed on the ledger: ${explorer('tx', hash)}` : `rejected in simulation: ${reason}`
    console.log(`${green('Blocked')}  ${description}  ${dim(proof)}`)
    return
  }
  throw new Error(`The attack worked: ${description}`)
}
