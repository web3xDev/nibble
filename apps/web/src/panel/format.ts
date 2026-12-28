import { fromUnits, toUnits } from '@nibble/core/units'

const CENT = 100_000n

/** Two decimals, rounded down so that it never promises more than there is. */
export function money(units: bigint): string {
  const cents = units / CENT
  return `${(cents / 100n).toLocaleString('en-US')}.${(cents % 100n).toString().padStart(2, '0')}`
}

/** Yield starts small, so below 100 USDC it shows four decimals. Rounded down too. */
export function fineMoney(units: bigint): string {
  if (units >= 100n * 100n * CENT) return money(units)
  const [whole, part] = [units / (100n * CENT), (units % (100n * CENT)) / 1_000n]
  return `${whole}.${part.toString().padStart(4, '0')}`
}

/** Reads what a person typed, such as "1,000.50". Returns null if it is not a positive amount. */
export function parseAmount(text: string): bigint | null {
  const plain = text.trim()
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,7})?$/.test(plain)) return null
  const units = toUnits(plain.replaceAll(',', ''))
  return units > 0n ? units : null
}

/** How many requests an amount pays for. */
export function requests(units: bigint, price: string): string {
  return (units / toUnits(price)).toLocaleString('en-US')
}

export function plain(units: bigint): string {
  return fromUnits(units)
}

export function short(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`
}

export function ago(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 2) return 'just now'
  if (seconds < 60) return `${seconds} s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`
  return `${Math.floor(seconds / 3600)} h ago`
}

type Spending = { active: boolean; dailyLimit: bigint; dailyRemaining: bigint }

/** Share of today's limit that is used, from 0 to 100. */
export function usedPercent({ dailyLimit, dailyRemaining }: Spending): number {
  return dailyLimit === 0n ? 100 : Number(((dailyLimit - dailyRemaining) * 100n) / dailyLimit)
}

export type Status = 'awake' | 'done' | 'stopped'

const LAST_BITE_MS = 60_000

/**
 * The limit counts yield when it moves into a channel, and the agent can still
 * pay with it afterwards. So an agent that paid a moment ago is not done yet.
 */
export function statusOf({ active, dailyRemaining }: Spending, paused: boolean, lastSale: number | undefined, now: number): Status {
  if (paused || !active) return 'stopped'
  const paidJustNow = lastSale !== undefined && now - lastSale < LAST_BITE_MS
  return dailyRemaining === 0n && !paidJustNow ? 'done' : 'awake'
}

/** An agent is worth a warning once it has used most of its limit for the day. */
export function nearLimit(agent: Spending): boolean {
  return agent.active && usedPercent(agent) >= 80
}
