const CACHE_MS = 1_000

export type Quote = { pair: string; price: string; at: string; source: 'coinbase' }

const cache = new Map<string, { quote: Promise<Quote>; at: number }>()

/** Current spot price. Requests within a second share one lookup. */
export function spotPrice(pair: string): Promise<Quote> {
  const cached = cache.get(pair)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.quote
  const quote = lookUp(pair)
  cache.set(pair, { quote, at: Date.now() })
  return quote
}

async function lookUp(pair: string): Promise<Quote> {
  const response = await fetch(`https://api.coinbase.com/v2/prices/${pair}/spot`, {
    signal: AbortSignal.timeout(5_000),
  })
  if (!response.ok) throw new Error(`Coinbase answered ${response.status}`)
  const { data } = (await response.json()) as { data: { amount: string } }
  return { pair, price: data.amount, at: new Date().toISOString(), source: 'coinbase' }
}
