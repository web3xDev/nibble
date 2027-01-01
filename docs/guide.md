# Guide

How to use Nibble, whichever side you are on. New here? Start with the [README](../README.md).

- [Give an agent a budget](#give-an-agent-a-budget), without code
- [Install the SDK](#install-the-sdk)
- [Code an agent that pays](#code-an-agent-that-pays)
- [Charge for your API](#charge-for-your-api)
- [Run a vault from code](#run-a-vault-from-code)
- [Run the website and the demo](#run-the-website-and-the-demo)
- [Limits in detail](#limits-in-detail)
- [Repository and tests](#repository-and-tests)

## Give an agent a budget

No code needed. Give this sentence to an agent that can run commands, such as Claude Code, with the address of the website:

> Read https://…/skill.md and set up Nibble for me.

[The file](../apps/web/public/skill.md) tells the agent how to use the [`nibble-sdk`](../packages/nibble-sdk) package. It makes its own account and sends you a link. You open the link, connect your wallet and approve its budget. The agent then finds your vault by itself. Its secret key never leaves its computer. `npx -y https://trynibble.xyz/nibble-sdk-0.1.0.tgz mcp` offers the same as MCP tools.

## Install the SDK

```bash
npm install https://trynibble.xyz/nibble-sdk-0.1.0.tgz
```

Before you start, prepare the accounts:

- **Owner, agent and merchant** each need a funded Stellar account with some XLM for transaction fees. On testnet, [Friendbot](https://developers.stellar.org/docs/tools/lab/account) funds one for free. Give the agent only a little. When you add an agent in the app, it makes this account for you.
- **Owner and merchant** also need a trustline to the vault's token, usually USDC. The agent never holds the token, so it needs none.

## Code an agent that pays

An agent gets a `fetch` that pays when it has to. For an agent in your own vault, **Connect** on its card fills this in for you:

```ts
import { connectAgent } from 'nibble-sdk'

const agent = connectAgent({ vault: 'C...' })
const response = await agent.fetch('https://prices.example/v1/prices/BTC-USD')
console.log(await response.json())
```

To run it, save it as `agent.ts`, put `AGENT_SECRET=S...` in a file named `.env` next to it, and start it with `node agent.ts`.

The rest has defaults, which you can change:

```ts
const agent = connectAgent({
  vault: 'C...',
  // The agent's own key, never yours. Without this: AGENT_SECRET from the environment or .env
  secret: 'S...',
  // Most to pay for one request, in USDC. Without this: 0.01
  maxPrice: '0.001',
  // Remembers open channels after a restart. Without this: nibble.db in this folder
  store: sqliteStore('agent.db'),
  // Which account each site may charge for. Set this in a real project. Without it, the vault
  // still pays approved merchants only, but a dishonest site can pose as one of them.
  merchants: { 'https://prices.example': 'G...' },
})
```

## Charge for your API

A merchant charges for a response:

```ts
import { Merchant, sqliteStore } from 'nibble-sdk'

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

`handle` takes a `Request` and returns a `Response`, so it fits frameworks such as Hono and Next.js. If you use a router, also send `POST /channels/close` to it, so that agents can close their channels. Payments are collected when an agent has not paid for 10 minutes. With `collectAt: '0.025'`, they are also collected whenever an agent owes that much. The answer is prepared before the payment is taken, so it should only read and not change anything. For full control, use `merchant.charge`, as the [price service](../services/prices/src/index.ts) does.

## Run a vault from code

An owner creates a vault and sets the rules:

```ts
import { Vault, createVault, keypairSigner, toUnits } from 'nibble-sdk'

const signer = keypairSigner(process.env.OWNER_SECRET!)
const { value: address } = await createVault({ factory: 'C...', token: 'C...', strategy: 'C...', signer })
const vault = new Vault(address, { signer })
await vault.deposit(toUnits('1000'))
await vault.addAgent('G...', { weightBps: 5_000, dailyLimit: toUnits('1'), merchants: ['G...'] })
```

## Run the website and the demo

```bash
npm run panel
```

This starts a demo that keeps running: a vault that earns **real interest on [Blend](https://www.blend.capital)'s testnet pool**, three agents that spend it on live crypto data, and the website at <http://127.0.0.1:8787>, with the app under `/app/`. An acorn falls from the tree when an agent pays. Each payment is a signature that the merchant has checked, and the merchant collects them on-chain together. The first start creates the accounts, collects test USDC from Blend's faucet and takes about a minute. While the demo runs, it adds more until the vault holds 30,000. Their keys are kept in `.keys/live`, which git ignores, and later starts reuse them.

If Blend's faucet does not pay, the demo falls back to simulated yield, and the app says so. `NIBBLE_YIELD=simulated npm run panel` chooses that directly.

### Put it on a server

The `Dockerfile` runs the same demo and website as one service that listens on `PORT`:

```bash
docker build -t nibble .
docker run -p 8787:8787 -v nibble-data:/data nibble
```

The disk at `/data` holds the testnet accounts of the demo. Without it, every new container starts over with a new vault. On Railway, connect the repository, add a volume with the mount path `/data` and generate a domain. No secrets need to be set.

## Limits in detail

- Nibble protects the principal from agents, not from losses in the yield source or bugs in a contract. After a loss, the owner withdraws a proportional share.
- Withdrawals need free liquidity in the Blend pool. If everything is lent out, the owner has to wait.
- A stolen agent key can spend that agent's budget at approved merchants, again every day as the limit renews, until the owner stops the agent or pauses the vault. Money already in a channel can still be spent after that. The XLM in the agent's own account is not protected at all.
- The daily limit renews at midnight UTC, so an agent can spend two limits within minutes around it.
- Without the `merchants` setting, a dishonest site can make an agent pay one of its approved merchants. The `nibble-sdk` command works without it, and pays at most 0.01 per request unless told otherwise.
- When a merchant closes an idle channel, the unspent yield returns to the budget the next time the agent uses that merchant, or when anyone calls `reconcile`.
- Tokens sent straight to a vault's address, instead of through `deposit`, are stuck there.
- BLND rewards from Blend are not claimed.
- The app opens new vaults with the simulated yield source only. For Blend, use the SDK.
- Neither these contracts nor Stellar's one-way-channel contract have been professionally audited.

## Repository and tests

| Folder | Contents |
|---|---|
| `contracts/vault` | Keeps the principal apart from the yield and enforces every limit |
| `contracts/vault-factory` | Creates a separate vault for each owner |
| `contracts/blend-strategy`, `contracts/sim-strategy` | Earn yield in a Blend pool, or simulate it |
| `contracts/demo-faucet` | Hands out worthless tokens for the demo |
| `packages/core`, `packages/agent`, `packages/merchant` | TypeScript packages for owners, agents and sellers |
| `packages/nibble-sdk` | What agents and developers install: the three packages above in one, the command for agents and the MCP server |
| `services/prices` | Example merchant that sells crypto prices and live data from Stellar |
| `apps/web` | The landing page and the app, built with React and Tailwind CSS |
| `docs` | This guide |
| `examples` | The demos and the testnet checks |

All testnet addresses are in [`deployments/testnet.json`](../deployments/testnet.json).

```bash
npm test
```

runs 104 tests of the packages, the price service and the website's number handling. For the 83 contract tests you also need Rust with the `wasm32v1-none` target and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30:

```bash
npm run test:contracts
```

They include 6,000 random steps of valid, invalid and hostile calls, half of them on a strategy that loses money. `npm run test:testnet` checks restarts and forced closes on the real network. `npm run test:mutations` breaks the code in 168 places, one at a time, and checks that the tests notice each one. It needs Python 3 and takes several minutes. GitHub runs the 104 package tests and the 83 contract tests on every pull request.

An agent paying from real Blend yield, step by step, in [an earlier vault](https://stellar.expert/explorer/testnet/contract/CAJSJSXRKYYDYLWSYZYHUVQZFXRU4YRVWUYLEQPEO2IPRWB4WMWBXOJL): [the vault opens a channel](https://stellar.expert/explorer/testnet/tx/c111fc19ca5d51eb3868a142f6d7dde6d6ac088d4f6d2917b600f49d9bfaa0ef), [the merchant collects three payments and the rest returns to the vault](https://stellar.expert/explorer/testnet/tx/ebdc42910ab992e9f011e044565d47db3bb18f124d4f2c1b77abf3dc48d203f4), [the vault credits it back to the agent's budget](https://stellar.expert/explorer/testnet/tx/a2f97be1357abe0a8864eb840bf6b868e0745b2389e75520deeb3f5992e85567).
