import { fromUnits, toUnits } from '@nibble/core/units'
import { Merchant, type MerchantEvent, type MerchantOptions } from '@nibble/merchant'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { dexPrice, networkFee, spotPrice, usdcSupply } from './sources.ts'

type Product = { path: string; item: string; lookUp: () => Promise<object> }

/** Everything that is for sale. Each answer costs the same. */
const PRODUCTS: Product[] = [
  ...['BTC-USD', 'ETH-USD', 'XLM-USD'].map((pair) => ({ path: `prices/${pair}`, item: `${pair} price`, lookUp: () => spotPrice(pair) })),
  { path: 'stellar/fee', item: 'Stellar network fee', lookUp: networkFee },
  { path: 'stellar/xlm-usdc', item: 'XLM price on Stellar’s DEX', lookUp: dexPrice },
  { path: 'stellar/usdc-supply', item: 'USDC supply on Stellar', lookUp: usdcSupply },
]
export const PRICE = '0.001'

/** An agent's payments are collected after this many, or once it has not paid for three minutes. */
const PAYMENTS_PER_COLLECTION = 25n
const IDLE_MS = 180_000

/** Sales that someone who opens the live feed sees right away. */
const RECENT_SALES = 20

export type Sale = { type: 'sale'; id: number; agent: string; item: string; price: string; at: number }

/** Payments that the shop collected from a channel, all in one transaction. */
export type Settlement = { type: 'settled'; agent: string; collected: string; payments: number; hash: string; at: number }

type FeedEvent = MerchantEvent | Sale | Settlement

const SETTLEMENTS_KEY = 'nibble:prices:settlements'
const RECENT_SETTLEMENTS = 20

export function settlementOf(event: MerchantEvent, at: number): Settlement | null {
  if ((event.type !== 'closed' && event.type !== 'collected') || !event.hash) return null
  const payments = Number(toUnits(event.collected) / toUnits(PRICE))
  // A channel can also close after everything was collected.
  if (payments === 0) return null
  return { type: 'settled', agent: event.key, collected: event.collected, payments, hash: event.hash, at }
}

/** Sells live crypto data, one payment per answer. */
export function createPriceService(options: Omit<MerchantOptions, 'onEvent' | 'closePath' | 'idleMs' | 'collectAt'>) {
  const listeners = new Set<(event: FeedEvent) => void>()
  const sales: Sale[] = []
  let sold = 0
  const emit = (event: FeedEvent) => listeners.forEach((listener) => listener(event))
  const merchant = new Merchant({
    ...options,
    closePath: '/channels/close',
    idleMs: IDLE_MS,
    collectAt: fromUnits(toUnits(PRICE) * PAYMENTS_PER_COLLECTION),
    onEvent: (event) => {
      emit(event)
      const settlement = settlementOf(event, Date.now())
      if (settlement) void remember(settlement).catch((error) => console.error('Could not keep a settlement.', error))
    },
  })

  /** Kept in the store, so that the latest transactions can still be checked after a restart. */
  async function remember(settlement: Settlement): Promise<void> {
    emit(settlement)
    await options.store.update(SETTLEMENTS_KEY, (known: Settlement[] | null) => ({
      op: 'set',
      value: [...(known ?? []), settlement].slice(-RECENT_SETTLEMENTS),
      result: undefined,
    }))
  }

  const app = new Hono()
  app.use(cors({ origin: '*', exposeHeaders: ['WWW-Authenticate', 'Payment-Receipt'] }))

  app.get('/', (c) =>
    c.json({
      name: 'Crypto data API (demo)',
      description: 'Crypto prices from Coinbase and live data from Stellar’s main network, paid per answer from an MPP channel.',
      endpoints: PRODUCTS.map(({ path }) => `/v1/${path}`),
      price: PRICE,
      recipient: merchant.address,
      token: options.token,
    }),
  )

  app.get('/v1/:kind/:name', async (c) => {
    const path = `${c.req.param('kind')}/${c.req.param('name')}`.toLowerCase()
    const product = PRODUCTS.find((known) => known.path.toLowerCase() === path)
    if (!product) return c.json({ error: 'unknown_product', endpoints: PRODUCTS.map((known) => `/v1/${known.path}`) }, 404)
    // Look the answer up first, so that nobody pays when its source is down.
    const answer = await product.lookUp().catch(() => null)
    if (!answer) return c.json({ error: 'source_unavailable' }, 503)
    const payment = await merchant.charge(c.req.raw, PRICE)
    if (!payment.paid) return payment.response
    const sale: Sale = { type: 'sale', id: ++sold, agent: payment.payer, item: product.item, price: PRICE, at: Date.now() }
    sales.push(sale)
    if (sales.length > RECENT_SALES) sales.shift()
    emit(sale)
    return payment.respond(Response.json(answer))
  })

  app.post('/channels/close', (c) => merchant.handleClose(c.req.raw))

  // Payments happen off-chain, so this feed is the only live view of them.
  app.get('/events', (c) =>
    streamSSE(c, async (stream) => {
      const listener = (event: FeedEvent) =>
        void stream.writeSSE({ event: event.type, data: JSON.stringify(event) })
      sales.forEach(listener)
      const settlements = ((await options.store.get(SETTLEMENTS_KEY)) ?? []) as Settlement[]
      settlements.forEach(listener)
      listeners.add(listener)
      stream.onAbort(() => void listeners.delete(listener))
      while (!stream.aborted) {
        await stream.writeSSE({ event: 'ping', data: '' })
        await stream.sleep(15_000)
      }
    }),
  )

  app.get('/channels', async (c) => c.json(await merchant.channels()))

  return { app, merchant }
}
