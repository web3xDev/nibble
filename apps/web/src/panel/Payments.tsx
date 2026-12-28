import type { Sale, Settlement } from '@nibble/prices'
import { useEffect, useState } from 'react'
import { saleKey } from './demo.ts'
import { explorer } from './deployment.ts'
import { ago } from './format.ts'
import { BACKDROP, Pet, type Kind } from '../shared/Pet.tsx'
import { Stall } from '../shared/Stall.tsx'

const SHOWN = 6
/** Every row is equally high, however long a name is, so that nothing below the list moves. */
const ROW = 'grid h-24 grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 border-t-[1.5px] border-line sm:h-17'

type Props = {
  sales: Sale[]
  /** The latest one. */
  settlement?: Settlement
  /** Without agents no payment will come, so no space is kept for any. */
  hasAgents: boolean
  connected: boolean
  merchant: string
  describe: (agent: string) => { name: string; kind: Kind }
}

export function Payments({ sales, settlement, hasAgents, connected, merchant, describe }: Props) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [])

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-[26px]">Live payments</h2>
        <span className="text-[15px] text-soft">{!connected ? 'Connecting to the merchant…' : sales.length > 0 || !hasAgents ? 'Straight from the merchant' : 'Waiting for the first payment…'}</span>
      </div>
      {settlement && <Settled settlement={settlement} now={now} />}
      {sales.length === 0 && !hasAgents ? (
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
                className={`${ROW} animate-arrive`}
              >
                <div className={`size-11 overflow-hidden rounded-2xl ${BACKDROP[kind]}`}>
                  <Pet kind={kind} className="mx-auto mt-0.5 w-10" />
                </div>
                <div>
                  <span className="line-clamp-2">
                    <b className="font-semibold">{name}</b> bought the <span className="whitespace-nowrap">{sale.item}</span> price
                  </span>
                  <small className="block text-sm text-soft">from {merchant}</small>
                </div>
                <div className="text-right font-semibold">
                  {sale.price} USDC
                  <small className="block text-sm font-normal text-soft">{ago(sale.at, now)}</small>
                </div>
              </li>
            )
          })}
          {Array.from({ length: Math.max(0, SHOWN - sales.length) }, (_, i) => (
            <li key={i} className={ROW} aria-hidden="true">
              <div className="size-11 rounded-2xl bg-meadow" />
              <div className="h-3.5 w-3/5 rounded-full bg-meadow" />
              <div className="h-3.5 w-20 rounded-full bg-meadow" />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Settled({ settlement: { collected, payments, hash, at }, now }: { settlement: Settlement; now: number }) {
  return (
    <div className="mb-4 flex items-center gap-3.5 rounded-[1.25rem] bg-meadow px-4 py-3.5">
      <svg viewBox="-10 2 136 156" className="h-11 shrink-0" aria-hidden="true">
        <Stall />
      </svg>
      <div className="flex flex-1 flex-wrap items-center justify-between gap-x-4">
        <div>
          <b className="font-semibold">Settled on Stellar: {collected} USDC</b>
          <small className="block text-sm text-soft">
            {payments} {payments === 1 ? 'payment' : 'payments'} in one transaction, {ago(at, now)}
          </small>
        </div>
        <a href={explorer('tx', hash)} target="_blank" rel="noreferrer" className="font-semibold link">See transaction</a>
      </div>
    </div>
  )
}
