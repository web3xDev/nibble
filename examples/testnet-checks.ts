/** Slower checks against the real contracts on testnet: `npm run test:testnet`. */
import assert from 'node:assert/strict'
import { connectAgent } from '@nibble/agent'
import { Vault, createVault, readChannel, testnet, toUnits } from '@nibble/core'
import { sqliteStore } from '@nibble/core/store'
import { createPriceService } from '@nibble/prices'
import { createAccount, deployment, getDemoTokens, listen, sleep, trustDemoToken } from './testnet.ts'

const { strategy, token } = deployment.demo

const [owner, shop, account] = await Promise.all([createAccount(), createAccount(), createAccount()])
await Promise.all([owner, shop].map(trustDemoToken))
await getDemoTokens(owner, toUnits('50000'))
const { value: address } = await createVault({
  factory: deployment.factory,
  token,
  strategy,
  signer: owner.signer,
})
const vault = new Vault(address, { signer: owner.signer })
await vault.deposit(toUnits('50000'))
await vault.addAgent(account.address, { weightBps: 10_000, dailyLimit: toUnits('5'), merchants: [shop.address] })
await sleep(10_000)

const { app, merchant } = createPriceService({
  secret: shop.secret,
  token,
  store: sqliteStore(':memory:'),
  challengeSecret: crypto.randomUUID() + crypto.randomUUID(),
})
await merchant.start()
const shopServer = await listen(app)
const QUOTE = `${shopServer.url}/v1/prices/XLM-USD`
const newAgent = (channelSize: string) =>
  connectAgent({ vault: address, secret: account.secret, maxPrice: '0.001', channelSize })
const findChannel = async () => (await vault.findChannel(account.address, shop.address))!

const agent = newAgent('0.003')
for (let i = 0; i < 5; i++) assert.equal((await agent.fetch(QUOTE)).status, 200)
assert.equal(agent.spent, '0.005')
const first = await findChannel()
assert.equal((await readChannel(testnet, first))!.deposit, toUnits('0.006'))
console.log('ok  a channel that runs out is topped up')

const restarted = newAgent('0.01')
assert.equal((await restarted.fetch(QUOTE)).status, 200)
const second = await findChannel()
assert.notEqual(second, first)
assert.equal((await readChannel(testnet, first))!.withdrawn, toUnits('0.005'))
console.log('ok  an agent that lost its memory settles the old channel and starts over')

await vault.startClose(second)
await sleep(31_000)
await merchant.watch()
const closed = (await readChannel(testnet, second))!
assert.deepEqual([closed.withdrawn, closed.closed], [toUnits('0.001'), true])
console.log('ok  a merchant collects what it is owed when the vault forces a close')

assert.equal((await restarted.fetch(QUOTE)).status, 200)
assert.notEqual(await findChannel(), second)
assert.equal((await vault.state()).principal, toUnits('50000'))
console.log('ok  the agent recovers the refund and opens a new channel')

merchant.stop()
shopServer.stop()
process.exit(0)
