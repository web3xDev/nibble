import type { Sale } from '@nibble/prices'
import { useEffect, useState } from 'react'

/** Served by `npm run panel`, next to the panel. */
export type Demo = {
  vault: string
  agents: { name: string; address: string }[]
  merchant: { name: string; address: string; price: string }
}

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

/** Payments as the merchant accepts them, newest first. They never appear on-chain one by one. */
export function useSales(): { sales: Sale[]; connected: boolean } {
  const [sales, setSales] = useState<Sale[]>([])
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    const events = new EventSource('/events')
    events.onopen = () => setConnected(true)
    events.onerror = () => setConnected(false)
    events.addEventListener('sale', ({ data }: MessageEvent<string>) => {
      const sale = JSON.parse(data) as Sale
      // After a reconnect the merchant repeats its latest sales.
      setSales((known) =>
        known.some((other) => saleKey(other) === saleKey(sale)) ? known : [sale, ...known].slice(0, MAX_SALES),
      )
    })
    return () => events.close()
  }, [])
  return { sales, connected }
}
