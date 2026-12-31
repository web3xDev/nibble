/** What an agent can do, the same on the command line and over MCP. */
import type { Settings, Status, Wallet } from './wallet.ts'

/** Longer answers would fill up the agent's memory. */
const MAX_BODY = 50_000

export async function showStatus(wallet: Wallet) {
  const status = await wallet.status()
  return { ...status, next: nextStep(status) }
}

export async function changeSettings(wallet: Wallet, changes: Settings) {
  wallet.configure(changes)
  return showStatus(wallet)
}

export async function fetchAndPay(wallet: Wallet, url: string, init: RequestInit) {
  const { response, price } = await wallet.fetch(url, init)
  const body = await response.text()
  return {
    status: response.status,
    paid: price ? `${price} USDC` : 'nothing',
    body: body.length > MAX_BODY ? `${body.slice(0, MAX_BODY)}… (${body.length - MAX_BODY} more characters)` : body,
  }
}

function nextStep({ address, vault, budget, choices }: Status): string {
  if (choices) return `Several vaults added you: ${choices.join(', ')}. Ask your owner which one to use, and set it.`
  if (!budget) return `Ask your owner to add ${address} as an agent in the Nibble app${vault ? ` again: vault ${vault} no longer has you` : ''}.`
  if (!budget.active) return 'Your owner stopped you. Ask them to start you again in the Nibble app.'
  if (Number(budget.available) === 0) return 'You are set up, but have nothing to spend right now. Wait for more yield, or for the daily limit to renew at midnight UTC.'
  return 'You are ready to pay.'
}
