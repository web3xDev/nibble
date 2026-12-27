import { Merchant, type MerchantEvent, type MerchantOptions } from '@nibble/merchant'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { spotPrice } from './coinbase.ts'

export const PAIRS = ['BTC-USD', 'ETH-USD', 'XLM-USD'] as const
export const PRICE = '0.001'

/** Sells live crypto prices, one payment per quote. */
export function createPriceService(options: Omit<MerchantOptions, 'onEvent' | 'closePath'>) {
  const listeners = new Set<(event: MerchantEvent) => void>()
  const merchant = new Merchant({
    ...options,
    closePath: '/channels/close',
    onEvent: (event) => listeners.forEach((listener) => listener(event)),
  })

  const app = new Hono()
  app.use(cors({ origin: '*', exposeHeaders: ['WWW-Authenticate', 'Payment-Receipt'] }))

  app.get('/', (c) =>
    c.json({
      name: 'Nibble Prices',
      description: 'Live crypto prices from Coinbase, paid per quote from an MPP channel.',
      endpoint: '/v1/prices/:pair',
      pairs: PAIRS,
      price: PRICE,
      recipient: merchant.address,
      token: options.token,
    }),
  )

  app.get('/v1/prices/:pair', async (c) => {
    const pair = PAIRS.find((known) => known === c.req.param('pair').toUpperCase())
    if (!pair) return c.json({ error: 'unknown_pair', pairs: PAIRS }, 404)
    // Look the price up first, so that nobody pays when Coinbase is down.
    const quote = await spotPrice(pair).catch(() => null)
    if (!quote) return c.json({ error: 'source_unavailable' }, 503)
    const payment = await merchant.charge(c.req.raw, PRICE)
    return payment.paid ? payment.respond(Response.json(quote)) : payment.response
  })

  app.post('/channels/close', (c) => merchant.handleClose(c.req.raw))

  // Payments happen off-chain, so this feed is the only live view of them.
  app.get('/events', (c) =>
    streamSSE(c, async (stream) => {
      const listener = (event: MerchantEvent) => void stream.writeSSE({ event: event.type, data: JSON.stringify(event) })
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
