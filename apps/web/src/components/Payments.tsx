import type { Sale } from '@nibble/prices'
import { useEffect, useState } from 'react'
import { saleKey } from '../lib/demo.ts'
import { ago } from '../lib/format.ts'
import { BACKDROP, Pet, type Kind } from './Pet.tsx'

const SHOWN = 6

type Props = { sales: Sale[]; connected: boolean; merchant: string; describe: (agent: string) => { name: string; kind: Kind } }

export function Payments({ sales, connected, merchant, describe }: Props) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [])

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-[26px]">Live payments</h2>
        <span className="text-[15px] text-soft">{connected ? 'Straight from the merchant' : 'Reconnecting to the merchant…'}</span>
      </div>
      {sales.length === 0 ? (
        <p className="border-t-[1.5px] border-line py-6 text-soft">
          No payments yet. They show up here the moment one of these agents pays {merchant}.
        </p>
      ) : (
        <ul>
          {sales.slice(0, SHOWN).map((sale) => {
            const { name, kind } = describe(sale.agent)
            return (
              <li
                key={saleKey(sale)}
                className="grid animate-arrive grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 border-t-[1.5px] border-line py-2.5"
              >
                <div className={`size-11 overflow-hidden rounded-2xl ${BACKDROP[kind]}`}>
                  <Pet kind={kind} className="mx-auto mt-0.5 w-10" />
                </div>
                <div>
                  <b className="font-semibold">{name}</b> bought the <span className="whitespace-nowrap">{sale.item}</span> price
                  <small className="block text-sm text-soft">from {merchant}</small>
                </div>
                <div className="text-right font-semibold">
                  {sale.price} USDC
                  <small className="block text-sm font-normal text-soft">{ago(sale.at, now)}</small>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
