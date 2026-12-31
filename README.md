# Nibble

**Your AI agents pay their own bills.**

Nibble is payment infrastructure for AI agents on Stellar. You deposit USDC once and it earns yield. Your agents pay for APIs and data with that yield only, so their budget refills itself. The deposit stays yours to withdraw, and agents can never touch it.

**[Open the live demo](https://clever-enjoyment-production-1b29dbdc.up.railway.app/app/)** or visit the [website](https://clever-enjoyment-production-1b29dbdc.up.railway.app). You can watch it without a wallet.

[![A rabbit, a hedgehog and a squirrel look over the words: Your agents pay their own bills](apps/web/public/card.png)](https://clever-enjoyment-production-1b29dbdc.up.railway.app/app/)

It runs on **Stellar testnet**. It has not been professionally audited, so do not use it with real money.

## Who it is for

- **Developers who run agents.** Today an agent that pays needs a funded wallet. The money in it earns nothing, someone has to top it up, and a stolen key empties it. With Nibble, the budget is the yield on a deposit, and a stolen key cannot reach the deposit. Until you stop the agent, the thief can spend its yield at merchants you approved, up to the daily limit, and take the little XLM the agent holds for fees.
- **API sellers.** Charge 0.001 USDC per request without accounts, cards or an on-chain transaction for every call.

## How it works

```mermaid
flowchart LR
    Owner -- "1. deposits USDC" --> Vault
    Vault -- "2. principal" --> Pool["Yield source (Blend)"]
    Pool -- yield --> Vault
    Agent -- "3. asks to spend" --> Vault
    Vault -- "4. yield only" --> Channel["Payment channel"]
    Agent -- "5. signed payment per request" --> Merchant
    Merchant -- "6. collects once" --> Channel
    Channel -- "7. unspent yield" --> Vault
```

The deposit is the vault's principal. Each time yield leaves the vault for a channel, the contract checks: is there enough yield, is the daily limit respected, is the merchant approved? Payments themselves are signatures sent with the request, using Stellar's [MPP channels](https://github.com/stellar/stellar-mpp-sdk), so they need no transaction of their own.

Yield is split between agents by weight. The platform takes 5% of the yield, never of the principal.

## How to run

You need [Node.js](https://nodejs.org) 22.18 or newer and an internet connection. No wallet, keys or tokens: the demo creates its own testnet accounts.

```bash
git clone https://github.com/web3xDev/nibble
```

```bash
cd nibble && npm ci
```

```bash
npm run demo
```

In about a minute and a half, the demo:

1. creates a vault and deposits 50,000 test tokens,
2. lets two agents buy live crypto prices for 0.001 each, until one of them reaches its daily limit,
3. steals an agent's key and tries to withdraw the principal, pay itself and overspend,
4. returns unspent yield and withdraws all 50,000 tokens.

It prints links to its transactions, so you can check them in a block explorer. **The demo's yield is simulated**: 4% a year, sped up 300 times. If testnet or its faucet is busy, run it again after a minute.

## Open the app

```bash
npm run panel
```

This starts a demo that keeps running: a vault that earns **real interest on [Blend](https://www.blend.capital)'s testnet pool**, three agents that spend it on live prices, and the website at <http://127.0.0.1:8787>, with the app under `/app/`. An acorn falls from the tree when an agent pays. Each payment is a signature that the merchant has checked, and the merchant collects them on-chain together. The first start creates the accounts, collects test USDC from Blend's faucet and takes about a minute. While the demo runs, it adds more until the vault holds 30,000. Their keys are kept in `.keys/live`, which git ignores, and later starts reuse them.

If Blend's faucet does not pay, the demo falls back to simulated yield, and the app says so. `NIBBLE_YIELD=simulated npm run panel` chooses that directly.

You can watch without a wallet. To open your own vault, connect a Stellar wallet that is set to testnet. The app gives you test tokens, and from there you can deposit, add agents, change their limits, stop them and withdraw. **Connect your agent** shows the sentence that lets an agent set itself up, and the code for your own agent with the addresses filled in. These vaults earn simulated yield, so a small deposit pays for something within minutes.

### Put it on a server

The `Dockerfile` runs the same demo and website as one service that listens on `PORT`:

```bash
docker build -t nibble .
docker run -p 8787:8787 -v nibble-data:/data nibble
```

The disk at `/data` holds the testnet accounts of the demo. Without it, every new container starts over with a new vault. On Railway, connect the repository, add a volume with the mount path `/data` and generate a domain. No secrets need to be set.

## Use it

### Give an agent a budget

No code needed. Give this sentence to an agent that can run commands, such as Claude Code, with the address of the website:

> Read https://…/skill.md and set up Nibble for me.

[The file](apps/web/public/skill.md) tells the agent how to use the [`nibble-agents`](packages/nibble-agents) package. It makes its own account and sends you a link. You open the link, connect your wallet and approve its budget. The agent then finds your vault by itself. Its secret key never leaves its computer. `npx -y https://clever-enjoyment-production-1b29dbdc.up.railway.app/nibble-agents-0.1.0.tgz mcp` offers the same as MCP tools.

### In your own code

```bash
npm install https://clever-enjoyment-production-1b29dbdc.up.railway.app/nibble-agents-0.1.0.tgz
```

Before you start, prepare the accounts:

- **Owner, agent and merchant** each need a funded Stellar account with some XLM for transaction fees. On testnet, [Friendbot](https://developers.stellar.org/docs/tools/lab/account) funds one for free. Give the agent only a little. When you add an agent in the app, **Create one for me** makes its account for you.
- **Owner and merchant** also need a trustline to the vault's token, usually USDC. The agent never holds the token, so it needs none.

**An agent** gets a `fetch` that pays when it has to. For a vault you opened in the app, **Connect your agent** fills this in for you:

```ts
import { connectAgent, sqliteStore } from 'nibble-agents'

const agent = connectAgent({
  vault: 'C...',
  secret: process.env.AGENT_SECRET!,
  maxPrice: '0.001',
  // Which account each site may charge for. Always set this.
  merchants: { 'https://prices.example': 'G...' },
  // Remembers open channels after a restart.
  store: sqliteStore('agent.db'),
})

const response = await agent.fetch('https://prices.example/v1/prices/BTC-USD')
console.log(await response.json())
```

To run it, save it as `agent.ts`, put `AGENT_SECRET=S...` in a file named `.env`, and start it:

```bash
node --env-file=.env agent.ts
```

**A merchant** charges for a response:

```ts
import { Merchant, sqliteStore } from 'nibble-agents'

const merchant = new Merchant({
  secret: process.env.MERCHANT_SECRET!,
  // The only token accepted, usually USDC.
  token: 'C...',
  // Remembers payments after a restart.
  store: sqliteStore('payments.db'),
})

// Every answer costs 0.001. An answer that fails is free.
export const handle = merchant.sell('0.001', () => Response.json({ answer: 42 }))
```

The secret key stays on your server. It signs the transactions that collect your payments and pays their fees. Use a separate account for this, not your main wallet: whoever gets into the server can take what is in it.

`handle` takes a `Request` and returns a `Response`, so it fits frameworks such as Hono and Next.js. If you use a router, also send `POST /channels/close` to it, so that agents can close their channels. The answer is prepared before the payment is taken, so it should only read and not change anything. For full control, use `merchant.charge`, as the [price service](services/prices/src/index.ts) does.

**An owner** creates a vault and sets the rules:

```ts
import { Vault, createVault, keypairSigner, toUnits } from 'nibble-agents'

const signer = keypairSigner(process.env.OWNER_SECRET!)
const { value: address } = await createVault({ factory: 'C...', token: 'C...', strategy: 'C...', signer })
const vault = new Vault(address, { signer })
await vault.deposit(toUnits('1000'))
await vault.addAgent('G...', { weightBps: 5_000, dailyLimit: toUnits('1'), merchants: ['G...'] })
```

## On testnet

| Contract | Address |
|---|---|
| Vault factory | [`CCBWH4EG…QCQXV`](https://stellar.expert/explorer/testnet/contract/CCBWH4EGTPHOU362S4RI4IYTHVNSUTMVR5KLM7MYSDQ5MCLVYL5QCQXV) |
| Vault of the live demo: 30,000 test USDC on Blend, whose real testnet interest pays three agents | [`CCBCQYXU…XSJZZ`](https://stellar.expert/explorer/testnet/contract/CCBCQYXU4KQ3SKPPU3H7EIXKOZCWBDSN7D6NNI7QQXNOMZVBFVFXSJZZ) |
| Blend strategy | [`CCMYZSES…M2HCX`](https://stellar.expert/explorer/testnet/contract/CCMYZSESPX463FX6IYWYIHY3O4HYFWT27ZWHPCYBCXI6BTF2ZOIM2HCX) |
| Simulated strategy, used by `npm run demo` and by vaults opened in the app | [`CCVVUUSZ…TJ4SG`](https://stellar.expert/explorer/testnet/contract/CCVVUUSZFF2K2QGKV73RMK7PRQOS4EWIW3C3WXLWN3HVKQGZGEATJ4SG) |

All addresses are in [`deployments/testnet.json`](deployments/testnet.json).

Transactions to look at:

- The live demo's merchant collecting [251 payments in one transaction](https://stellar.expert/explorer/testnet/tx/e736a5f6043fa12ac2ad9f56c3bc7823ed724a9081fed922e3b8931a3a52a81c), all paid from the yield of the vault above.
- An agent paying from **real Blend yield**, in [an earlier vault](https://stellar.expert/explorer/testnet/contract/CAJSJSXRKYYDYLWSYZYHUVQZFXRU4YRVWUYLEQPEO2IPRWB4WMWBXOJL): [the vault opens a channel](https://stellar.expert/explorer/testnet/tx/c111fc19ca5d51eb3868a142f6d7dde6d6ac088d4f6d2917b600f49d9bfaa0ef), [the merchant collects three payments and the rest returns to the vault](https://stellar.expert/explorer/testnet/tx/ebdc42910ab992e9f011e044565d47db3bb18f124d4f2c1b77abf3dc48d203f4), [the vault credits it back to the agent's budget](https://stellar.expert/explorer/testnet/tx/a2f97be1357abe0a8864eb840bf6b868e0745b2389e75520deeb3f5992e85567).
- A stolen agent key [failing to withdraw the principal](https://stellar.expert/explorer/testnet/tx/5a0d4b839f44d59a00dc63db7f850f1ad78397d996882cbfb6376d0d2a087ef8), and the owner [withdrawing all of it](https://stellar.expert/explorer/testnet/tx/89dbc6fe859e0c6800ef2b040d3d10ebbcaebc1a9729669ef5282c0916618a33).

## What is in the repository

| Folder | Contents |
|---|---|
| `contracts/vault` | Keeps the principal apart from the yield and enforces every limit |
| `contracts/vault-factory` | Creates a separate vault for each owner |
| `contracts/blend-strategy`, `contracts/sim-strategy` | Earn yield in a Blend pool, or simulate it |
| `contracts/demo-faucet` | Hands out worthless tokens for the demo |
| `packages/core`, `packages/agent`, `packages/merchant` | TypeScript packages for owners, agents and sellers |
| `packages/nibble-agents` | What agents and developers install: the three packages above in one, the command for agents and the MCP server |
| `services/prices` | Example merchant that sells live Coinbase prices |
| `apps/web` | The landing page and the app, built with React and Tailwind CSS |
| `examples` | The demos and the testnet checks |

## Tests

```bash
npm test
```

runs 90 tests of the packages, the price service and the website's number handling. For the 77 contract tests you also need Rust with the `wasm32v1-none` target and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30:

```bash
npm run test:contracts
```

They include 6,000 random steps of valid, invalid and hostile calls, half of them on a strategy that loses money. `npm run test:testnet` checks restarts and forced closes on the real network. `npm run test:mutations` breaks the code in 156 places, one at a time, and checks that the tests notice each one. It needs Python 3 and takes several minutes. GitHub runs the 90 package tests and the 77 contract tests on every pull request.

## What is simulated, unfinished or limited

**Simulated**
- `npm run demo` and the vaults that visitors open in the app use a simulated yield source and a worthless token.
- The vault that the app shows first earns real interest from Blend, but on testnet: the money is worthless and the rate says nothing about mainnet.

**Unfinished**
- With a real wallet, the app has been tried by hand on testnet with Varial: opening a vault, depositing and adding an agent. The other wallets it offers have not been tried.
- The app opens new vaults with the simulated yield source only. For Blend, use the `core` package.
- `nibble-agents` is not on npm yet. The website serves it, built from this repository.

**Limits**
- Nibble protects the principal from agents, not from losses in the yield source or bugs in a contract. After a loss, the owner withdraws a proportional share.
- Withdrawals need free liquidity in the Blend pool. If everything is lent out, the owner has to wait.
- A stolen agent key can spend that agent's budget at approved merchants, again every day as the limit renews, until the owner stops the agent or pauses the vault. Money already in a channel can still be spent after that. The XLM in the agent's own account is not protected at all.
- The daily limit renews at midnight UTC, so an agent can spend two limits within minutes around it.
- Without the `merchants` setting, a dishonest site can make an agent pay one of its approved merchants. The `nibble-agents` command works without it, and pays at most 0.01 per request unless told otherwise.
- When a merchant closes an idle channel, the unspent yield returns to the budget the next time the agent uses that merchant, or when anyone calls `reconcile`.
- Tokens sent straight to a vault's address, instead of through `deposit`, are stuck there.
- BLND rewards from Blend are not claimed.

**Unaudited**
- Neither these contracts nor Stellar's one-way-channel contract have been professionally audited.
- OpenZeppelin's `Ownable` and `Pausable` come from a pinned commit after the audited 0.8.0 release, because that release does not support Soroban SDK 30.

## License

[Apache License 2.0](LICENSE). Bundled third-party files are listed in [NOTICE](NOTICE).
