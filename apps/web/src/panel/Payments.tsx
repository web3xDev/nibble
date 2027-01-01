import type { Sale, Settlement } from '@nibble/prices'
import { useEffect, useState } from 'react'
import { waitingPayments, type Channel } from './demo.ts'
import { explorer } from './deployment.ts'
import { ago } from './format.ts'
import { Acorn, BACKDROP, Pet, type Kind } from '../shared/Pet.tsx'

const SHOWN = 6
/** The merchant collects after this many payments, so a full row is about to be emptied. */
const ACORNS = 25
/** Every row is equally high, so that nothing below the list moves. */
const ROW = 'flex h-37 items-center gap-3 border-t-[1.5px] border-line sm:h-28 sm:gap-4'

type Props = {
  agents: string[]
  sales: Sale[]
  settlements: Settlement[]
  /** Null until the merchant has answered. */
  channels: Channel[] | null
  /** It is not known yet whether there are payments. */
  isLoading: boolean
  connected: boolean
  merchant: string
  price: string
  describe: (agent: string) => { name: string; kind: Kind }
}

export function Payments({ agents, sales, settlements, channels, isLoading: isWaiting, connected, merchant, price, describe }: Props) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [])

  const isLoading = isWaiting || channels === null
  const rows = agents
    .map((agent) => ({
      agent,
      sale: sales.find((sale) => sale.agent === agent),
      settlement: settlements.find((settlement) => settlement.agent === agent),
      waiting: waitingPayments(channels ?? [], agent, price),
    }))
    .filter(({ sale, settlement, waiting }) => sale || settlement || waiting > 0)
    .slice(0, SHOWN)

  return (
    <section>
      <div className="mb-4">
        <h2 className="text-[26px]">Live payments</h2>
        <p className="mt-1 text-soft">
          {connected || isLoading
            ? 'Each acorn is an MPP payment. Many are collected in one Stellar transaction.'
            : 'Connecting to the merchant…'}
        </p>
      </div>
      {isLoading ? (
        <ul aria-hidden="true">
          {Array.from({ length: Math.min(SHOWN, agents.length || 3) }, (_, i) => (
            <li key={i} className={ROW}>
              <div className="size-14 rounded-2xl bg-meadow sm:size-16" />
              <div className="h-3.5 w-3/5 rounded-full bg-meadow" />
            </li>
          ))}
        </ul>
      ) : rows.length === 0 ? (
        <p className="border-t-[1.5px] border-line py-6 text-soft">
          No payments yet. {agents.length > 0 ? `They show up here as soon as an agent pays ${merchant}.` : 'Add an agent first.'}
        </p>
      ) : (
        <ul>
          {rows.map(({ agent, sale, settlement, waiting }) => {
            const { name, kind } = describe(agent)
            // The merchant stops counting a channel once it starts to close it.
            const isClosing = waiting === 0 && sale !== undefined && sale.at > (settlement?.at ?? 0)
            const isCollecting = waiting >= ACORNS || isClosing
            return (
              <li key={agent} className={ROW}>
                <div className={`size-14 shrink-0 overflow-hidden rounded-2xl sm:size-16 ${BACKDROP[kind]}`}>
                  <Pet kind={kind} className="mx-auto mt-0.5 w-[90%]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="line-clamp-2 sm:line-clamp-1">
                      <b className="font-semibold">{name}</b>
                      {sale && ` bought the ${sale.item} price`}
                    </span>
                    {sale && <small className="shrink-0 text-sm text-soft">{ago(sale.at, now)}</small>}
                  </div>
                  <div className="my-1.5 flex h-6 items-center justify-between gap-3">
                    <Acorns waiting={waiting} />
                    <b className="shrink-0 text-[15px] font-semibold">{isCollecting ? 'Collecting…' : waiting === 0 ? 'All collected' : `${waiting} ${waiting === 1 ? 'payment' : 'payments'}`}</b>
                  </div>
                  <small className="block text-sm text-soft">
                    {settlement ? (
                      <>
                        Last collected: {settlement.payments} {settlement.payments === 1 ? 'payment' : 'payments'}, {ago(settlement.at, now)}.{' '}
                        <a href={explorer('tx', settlement.hash)} target="_blank" rel="noreferrer" className="font-semibold whitespace-nowrap text-ink link">See transaction</a>
                      </>
                    ) : 'Nothing collected yet'}
                  </small>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** One for each signed payment, and pale ones for those to come. */
function Acorns({ waiting }: { waiting: number }) {
  return (
    <div className="flex min-w-0 flex-1 gap-[2px] sm:gap-[3px]" aria-hidden="true">
      {Array.from({ length: ACORNS }, (_, i) => (
        <svg key={`${i} ${i < waiting}`} viewBox="-12 -16 24 36" className={`max-h-6 min-w-0 flex-[0_1_1rem] ${i < waiting ? 'animate-arrive' : 'opacity-15 grayscale'}`}>
          <Acorn />
        </svg>
      ))}
    </div>
  )
}
