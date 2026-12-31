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

This opens the website at <http://127.0.0.1:8787>, with the app under `/app/`. Three agents spend **real interest from [Blend](https://www.blend.capital)'s testnet pool** on live prices, and an acorn falls from the tree when one pays. The first start takes about a minute.

You can watch without a wallet. To open your own vault, connect a Stellar wallet that is set to testnet. The app gives you test tokens. [More about the demo, and how to put it on a server](docs/guide.md#run-the-website-and-the-demo).

## Use it

**Give an agent a budget.** No code needed. Give this sentence to an agent that can run commands, such as Claude Code:

> Read https://clever-enjoyment-production-1b29dbdc.up.railway.app/skill.md and set up Nibble for me.

It makes its own account and sends you a link, where you approve its budget with your wallet.

**Code your own agent.** The SDK gives it a `fetch` that pays when a site asks for money.

**Charge for your API.** Wrap the function that answers requests, and every answer has a price:

```ts
const api = merchant.sell('0.001', answer)
```

**[Read the guide](docs/guide.md)** for the installation and complete examples.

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
| `docs` | The guide for agents, sellers and vault owners |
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
- Nibble protects the principal from agents, not from losses in the yield source or bugs in a contract.
- Withdrawals need free liquidity in the Blend pool. If everything is lent out, the owner has to wait.
- A stolen agent key can spend that agent's budget at approved merchants until the owner stops the agent, and money already in a channel even after that.
- Without the `merchants` setting, a dishonest site can make an agent pay one of its approved merchants.

The guide has [the full list](docs/guide.md#limits-in-detail).

**Unaudited**
- Neither these contracts nor Stellar's one-way-channel contract have been professionally audited.
- OpenZeppelin's `Ownable` and `Pausable` come from a pinned commit after the audited 0.8.0 release, because that release does not support Soroban SDK 30.

## License

[Apache License 2.0](LICENSE). Bundled third-party files are listed in [NOTICE](NOTICE).
