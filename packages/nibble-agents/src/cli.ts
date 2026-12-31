#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { changeSettings, fetchAndPay, showStatus } from './actions.ts'
import { fetchInput, setupInput } from './input.ts'
import { createServer } from './server.ts'
import { Wallet } from './wallet.ts'

const HELP = `Lets an agent pay its own bills with Nibble.

  nibble-agents status        Your address, your budget and what is left to set up
  nibble-agents fetch <url>   Request a URL, and pay when the site asks for it
      -X, --method <method>   -H, --header <"Name: value">   -d, --data <body>
  nibble-agents setup         Change --vault <C...> or --max-price <USDC>
      --key-file <.env>       Be the agent whose AGENT_SECRET is in this file
  nibble-agents mcp           Offer the same as MCP tools

The agent's key stays in ~/.nibble, or in the folder that NIBBLE_HOME names.`

try {
  await run()
} catch (error) {
  console.error(error instanceof z.ZodError ? error.issues.map(({ message }) => message).join('\n') : (error as Error).message)
  process.exitCode = 1
}

async function run(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      method: { type: 'string', short: 'X' },
      header: { type: 'string', short: 'H', multiple: true },
      data: { type: 'string', short: 'd' },
      vault: { type: 'string' },
      'max-price': { type: 'string' },
      'key-file': { type: 'string' },
    },
  })
  const wallet = (keyFile?: string) => new Wallet(process.env.NIBBLE_HOME ?? join(homedir(), '.nibble'), keyFile)
  const [command, url] = positionals
  if (command === 'status') return print(await showStatus(wallet()))
  if (command === 'setup') {
    const changes = z.object(setupInput).parse({ vault: values.vault, maxPrice: values['max-price'] })
    return print(await changeSettings(wallet(values['key-file']), changes))
  }
  if (command === 'fetch') {
    const { url: checked, ...init } = z.object(fetchInput).parse({
      url,
      method: values.method?.toUpperCase() ?? (values.data === undefined ? 'GET' : 'POST'),
      headers: Object.fromEntries((values.header ?? []).map(splitHeader)),
      body: values.data,
    })
    return print(await fetchAndPay(wallet(), checked, init))
  }
  if (command === 'mcp') return createServer(wallet()).connect(new StdioServerTransport())
  console.log(HELP)
}

function splitHeader(header: string): [string, string] {
  const colon = header.indexOf(':')
  if (colon < 1) throw new Error(`A header looks like "Name: value", not "${header}"`)
  return [header.slice(0, colon).trim(), header.slice(colon + 1).trim()]
}

function print(result: object): void {
  console.log(JSON.stringify(result, null, 2))
}
