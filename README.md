# Nibble

**Your AI agents pay their own bills.**

Today, an agent that pays needs a funded wallet. The money in it earns nothing, someone has to top it up, and a stolen key empties it.

Nibble is payment infrastructure for AI agents on Stellar. You deposit USDC once and it earns yield. Your agents pay for APIs and data with that yield only, so their budget refills itself. The deposit stays yours to withdraw, and agents can never touch it.

**An example:** at 4% a year, 1,000 USDC would pay for about 38,000 requests a year at 0.001 USDC each. You would still have your 1,000 USDC.

**[Website](https://trynibble.xyz)** · **[Watch the one-minute video](https://www.youtube.com/watch?v=NAqJpa242c4)** · **[SDK on npm](https://www.npmjs.com/package/nibble-sdk)**

**[Open the app](https://trynibble.xyz/app/)** and choose a vault:

- **Demo vault:** watch three agents pay for live crypto data with real testnet yield. No wallet needed.
- **Your vault:** connect a Stellar testnet wallet, get free test USDC and give your own agent a budget. Its yield is simulated: 4% a year, sped up 300 times, so that your agent can pay right away.

[![A rabbit, a hedgehog and a squirrel look over the words: Your agents pay their own bills](apps/web/public/card.png)](https://trynibble.xyz)

It runs on **Stellar testnet**. It has not been professionally audited, so do not use it with real money.

## Why Nibble

- **A stolen key cannot reach the deposit.** The vault contract on Stellar enforces the rules, not the app or the SDK. All a thief can take from the vault is that agent's yield, within its daily limit and only at merchants you approved, until you stop it. Money already in a payment channel can still be spent after that. [See a stolen key fail](https://stellar.expert/explorer/testnet/tx/5a0d4b839f44d59a00dc63db7f850f1ad78397d996882cbfb6376d0d2a087ef8).
- **Budgets refill themselves.** The live demo's three agents pay with real interest from [Blend](https://www.blend.capital)'s testnet pool.
- **Tiny payments over MPP.** Agents pay through channels of the [Machine Payments Protocol](https://github.com/stellar/stellar-mpp-sdk) on Stellar. Each payment is a signature, not a transaction, so 0.001 USDC per request makes sense. [251 payments of 0.001 USDC, one transaction](https://stellar.expert/explorer/testnet/tx/e736a5f6043fa12ac2ad9f56c3bc7823ed724a9081fed922e3b8931a3a52a81c).
- **One sentence to set up.** Paste it into Claude Code and approve the budget. Works over MCP too.
- **Tested like an attacker would.** 83 contract tests with 6,000 random and hostile steps, and 168 deliberate bugs that the tests have to catch. [More about the tests](docs/guide.md#repository-and-tests).

## How it works

```mermaid
flowchart LR
    Owner -- "1. deposits USDC" --> Vault
    Vault -- "2. principal" --> Pool["Yield source (Blend)"]
    Pool -- yield --> Vault
    Agent -- "3. asks to spend" --> Vault
    Vault -- "4. yield only" --> Channel["Payment channel"]
    Agent -- "5. signed payment per request" --> Merchant
    Merchant -- "6. collects many at once" --> Channel
    Channel -- "7. unspent yield" --> Vault
```

Whenever money leaves the vault for an agent, the contract checks that it is yield, within the daily limit, and for a merchant you approved.

The agent signs each payment, and the merchant collects many at once. Nibble takes 5% of the yield, never of the deposit.

## Use it

**Give an agent a budget.** Paste this into Claude Code or a similar agent, and it sends you a link to approve:

> Read https://trynibble.xyz/skill.md and set up Nibble for me.

For agents without a command line, there is an [MCP server](docs/guide.md#give-an-agent-a-budget) that does the same.

**Code your own agent.** Its `fetch` pays when a site asks for money:

```ts
const agent = connectAgent({ vault: 'C...' })
const response = await agent.fetch('https://prices.example/v1/prices/BTC-USD')
```

**Charge for your API.** Every answer has a price:

```ts
const api = merchant.sell('0.001', answer)
```

The [guide](docs/guide.md) has the installation and complete examples.

## How to run

You need [Node.js](https://nodejs.org) 22.18 or newer. No wallet, keys or tokens.

```bash
git clone https://github.com/web3xDev/nibble
```

```bash
cd nibble && npm ci
```

```bash
npm run demo
```

In about a minute and a half, two agents buy live prices on testnet, a stolen key tries to take the deposit and fails, and the owner withdraws everything. To open the website and the app on your computer, run `npm run panel`.

## On testnet

| Contract | Address |
|---|---|
| Vault factory | [`CCBWH4EG…QCQXV`](https://stellar.expert/explorer/testnet/contract/CCBWH4EGTPHOU362S4RI4IYTHVNSUTMVR5KLM7MYSDQ5MCLVYL5QCQXV) |
| Vault of the live demo: 30,000 test USDC on Blend, whose real testnet interest pays three agents | [`CCBCQYXU…XSJZZ`](https://stellar.expert/explorer/testnet/contract/CCBCQYXU4KQ3SKPPU3H7EIXKOZCWBDSN7D6NNI7QQXNOMZVBFVFXSJZZ) |
| Blend strategy | [`CCMYZSES…M2HCX`](https://stellar.expert/explorer/testnet/contract/CCMYZSESPX463FX6IYWYIHY3O4HYFWT27ZWHPCYBCXI6BTF2ZOIM2HCX) |
| Simulated strategy, used by `npm run demo` and by vaults opened in the app | [`CCVVUUSZ…TJ4SG`](https://stellar.expert/explorer/testnet/contract/CCVVUUSZFF2K2QGKV73RMK7PRQOS4EWIW3C3WXLWN3HVKQGZGEATJ4SG) |

[What is in each folder, and how to run the tests](docs/guide.md#repository-and-tests)

## What's next

Today the demo agents buy prices and Stellar data. Next, the same budget could pay for compute, the agent's own hosting and structured data: any API that takes MPP channel payments.

We also want more yield sources, such as DeFindex, and shared vaults, where a team funds its agents together. A vault already talks to its yield source through [one small interface](contracts/interface/src/lib.rs), so a new source doesn't change the vault.

## Good to know

- The live demo's vault earns real interest, but on testnet. `npm run demo` and the vaults you open in the app use **simulated yield** and worthless tokens.
- Nibble protects the deposit from agents, not from losses in the yield source or bugs in a contract.
- OpenZeppelin's `Ownable` and `Pausable` come from a pinned commit after the audited 0.8.0 release, which does not support Soroban SDK 30.
- With a real wallet, the app has been tried with Varial only.

[All limits in detail](docs/guide.md#limits-in-detail)

## License

[Apache License 2.0](LICENSE). Bundled third-party files are listed in [NOTICE](NOTICE).
