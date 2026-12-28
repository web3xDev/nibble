/** What the landing page's calculator assumes. */
export const RATE = 0.04
export const NIBBLE_SHARE = 0.05
export const PRICE = 0.001

/** What a deposit earns for agents in a year, and how many requests that pays for every day. */
export function budget(deposit: number): { perYear: number; requestsPerDay: number } {
  const perYear = deposit * RATE * (1 - NIBBLE_SHARE)
  return { perYear, requestsPerDay: Math.floor(perYear / PRICE / 365) }
}
