# Nibble

Your agents pay their own bills. The owner deposits USDC on Stellar, and agents spend only the yield, never the deposit. It runs on Stellar testnet and is not audited, so use it with test money only.

## Give an agent a budget

No code needed. The agent runs:

```bash
npx -y https://clever-enjoyment-production-1b29dbdc.up.railway.app/nibble-agents-0.1.1.tgz status
```

It makes its own account, whose key stays in `~/.nibble`, and shows its address. Once its owner has added that address in the Nibble app, the agent finds its vault by itself and can buy things. If the app made the key, `setup --key-file .env` takes it from there first.

```bash
npx -y https://clever-enjoyment-production-1b29dbdc.up.railway.app/nibble-agents-0.1.1.tgz fetch https://shop.example/v1/quote
```

For agents without a command line, `npx -y https://clever-enjoyment-production-1b29dbdc.up.railway.app/nibble-agents-0.1.1.tgz mcp` offers the same as MCP tools.

The agent can pay only the accounts its owner approved, up to its daily limit and at most 0.01 USDC per request. The vault's contract enforces the first two.

## In your own code

```bash
npm install https://clever-enjoyment-production-1b29dbdc.up.railway.app/nibble-agents-0.1.1.tgz
```

An agent gets a `fetch` that pays when it has to:

```ts
import { connectAgent, sqliteStore } from 'nibble-agents'

const agent = connectAgent({
  vault: 'C...',
  secret: process.env.AGENT_SECRET!,
  maxPrice: '0.001',
  // Which account each site may charge for
  merchants: { 'https://shop.example': 'G...' },
  store: sqliteStore('agent.db'),
})
const response = await agent.fetch('https://shop.example/v1/quote')
```

An API charges for its answers:

```ts
import { Merchant, sqliteStore } from 'nibble-agents'

const merchant = new Merchant({
  secret: process.env.MERCHANT_SECRET!,
  token: 'C...',
  store: sqliteStore('payments.db'),
})
export const handle = merchant.sell('0.001', () => Response.json({ answer: 42 }))
```

The [guide](https://github.com/web3xDev/nibble/blob/main/docs/guide.md) explains both, and how to run a vault from code. Needs Node.js 22.18 or newer.
