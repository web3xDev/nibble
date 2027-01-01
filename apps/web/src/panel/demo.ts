import { toUnits } from '@nibble/core/units'
import type { Sale, Settlement } from '@nibble/prices'
import { useEffect, useState } from 'react'

/** Served by `npm run panel`, next to the panel. */
export type Demo = {
  vault: string
  agents: { name: string; address: string }[]
  merchant: { name: string; address: string; price: string }
}

/** A payment channel that the merchant has not collected from yet. */
export type Channel = { channel: string; key: string; signed: string; collected: string }

const MAX_SALES = 200

export function useDemo(): { demo: Demo | null; failed: boolean } {
  const [demo, setDemo] = useState<Demo | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (demo) return
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      try {
        const response = await fetch('/demo')
        if (!response.ok) throw new Error(`The demo answered ${response.status}`)
        setDemo((await response.json()) as Demo)
        setFailed(false)
      } catch {
        setFailed(true)
        timer = setTimeout(load, 5_000)
      }
    }
    void load()
    return () => clearTimeout(timer)
  }, [demo])
  return { demo, failed }
}

export const saleKey = (sale: Sale) => `${sale.at}-${sale.id}`

/** How many signed payments of an agent are not collected yet. */
export function waitingPayments(channels: Channel[], agent: string, price: string): number {
  return channels
    .filter(({ key }) => key === agent)
    .reduce((sum, { signed, collected }) => sum + Number((toUnits(signed) - toUnits(collected)) / toUnits(price)), 0)
}

/** Payments as the merchant accepts them, newest first. They never appear on-chain one by one, only when the merchant settles. */
export function useSales(): { sales: Sale[]; settlements: Settlement[]; channels: Channel[] | null; connected: boolean } {
  const [sales, setSales] = useState<Sale[]>([])
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [channels, setChannels] = useState<Channel[] | null>(null)
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    const events = new EventSource('/events')
    // The merchant first repeats its latest sales and then sends a ping.
    events.addEventListener('ping', () => setConnected(true))
    const loadChannels = async () => {
      const response = await fetch('/channels').catch(() => null)
      if (response?.ok) setChannels((await response.json()) as Channel[])
    }
    // These arrive as they happen and are not repeated. The regular ping makes up for a request that failed.
    for (const type of ['ping', 'opened', 'paid', 'collected', 'closed']) events.addEventListener(type, () => void loadChannels())
    events.onerror = () => setConnected(false)
    events.addEventListener('sale', ({ data }: MessageEvent<string>) => {
      const sale = JSON.parse(data) as Sale
      // After a reconnect the merchant repeats its latest sales.
      setSales((known) =>
        known.some((other) => saleKey(other) === saleKey(sale)) ? known : [sale, ...known].slice(0, MAX_SALES),
      )
    })
    events.addEventListener('settled', ({ data }: MessageEvent<string>) => {
      const settlement = JSON.parse(data) as Settlement
      setSettlements((known) =>
        known.some(({ hash }) => hash === settlement.hash) ? known : [settlement, ...known].slice(0, MAX_SALES),
      )
    })
    return () => events.close()
  }, [])
  return { sales, settlements, channels, connected }
}
