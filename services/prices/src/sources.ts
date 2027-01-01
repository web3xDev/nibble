import { fromUnits, toUnits } from '@nibble/core/units'

const CACHE_MS = 1_000
const HORIZON = 'https://horizon.stellar.org'
/** The account that issues Circle's USDC on Stellar's main network. */
const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'

const cache = new Map<string, { answer: Promise<unknown>; at: number }>()

/** Requests for the same address within a second share one lookup. */
function load<T>(url: string): Promise<T> {
  const cached = cache.get(url)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.answer as Promise<T>
  const answer = lookUp(url)
  cache.set(url, { answer, at: Date.now() })
  answer.catch(() => cache.delete(url))
  return answer as Promise<T>
}

async function lookUp(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5_000) })
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`)
  return response.json()
}

const now = () => new Date().toISOString()

export async function spotPrice(pair: string) {
  const { data } = await load<{ data: { amount: string } }>(`https://api.coinbase.com/v2/prices/${pair}/spot`)
  return { pair, price: data.amount, at: now(), source: 'coinbase' }
}

/** What a typical recent transaction on Stellar paid per operation. */
export async function networkFee() {
  const stats = await load<{ last_ledger: string; fee_charged: { p50: string } }>(`${HORIZON}/fee_stats`)
  return { fee: stats.fee_charged.p50, unit: 'stroops', ledger: Number(stats.last_ledger), at: now(), source: 'stellar' }
}

/** The best offers for XLM in the exchange that is built into Stellar. */
export async function dexPrice() {
  const usdc = `buying_asset_type=credit_alphanum4&buying_asset_code=USDC&buying_asset_issuer=${USDC_ISSUER}`
  type Offer = { price: string }
  const { bids, asks } = await load<{ bids: Offer[]; asks: Offer[] }>(`${HORIZON}/order_book?selling_asset_type=native&${usdc}&limit=1`)
  if (!bids[0] || !asks[0]) throw new Error('Nobody trades XLM for USDC right now')
  return { pair: 'XLM-USDC', bid: bids[0].price, ask: asks[0].price, at: now(), source: 'stellar' }
}

/** All USDC on Stellar: in accounts, contracts, liquidity pools and claimable balances. */
export async function usdcSupply() {
  type Asset = { balances: Record<string, string>; contracts_amount: string; liquidity_pools_amount: string; claimable_balances_amount: string }
  const { _embedded } = await load<{ _embedded: { records: Asset[] } }>(`${HORIZON}/assets?asset_code=USDC&asset_issuer=${USDC_ISSUER}`)
  const asset = _embedded.records[0]
  if (!asset) throw new Error('USDC was not found')
  const held = [...Object.values(asset.balances), asset.contracts_amount, asset.liquidity_pools_amount, asset.claimable_balances_amount]
  return { asset: 'USDC', supply: fromUnits(held.reduce((sum, amount) => sum + toUnits(amount), 0n)), at: now(), source: 'stellar' }
}
