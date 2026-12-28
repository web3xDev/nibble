import type { Sale } from '@nibble/prices'
import { useEffect, useRef } from 'react'
import { saleKey } from './demo.ts'
import { Acorn, KINDS, type Kind } from '../shared/Pet.tsx'
import { ACORNS, Cloud, HangingAcorns, SeatedPet, Tree, dropAcorn, type Place } from '../shared/scenery.tsx'

const SEATS: Record<Kind, Place> = {
  squirrel: { x: 194, y: 324, scale: 1.15 },
  hedgehog: { x: 486, y: 338, scale: 1.08 },
  rabbit: { x: 640, y: 346, scale: 0.96 },
}

export type Seat = { address: string; resting: boolean }

/**
 * The principal is the tree and the yield its acorns. Every payment drops one
 * into the mouth of the agent that paid. The tree itself never changes.
 */
export function Scene({ seats, sales }: { seats: Seat[]; sales: Sale[] }) {
  const svg = useRef<SVGSVGElement>(null)
  const seen = useRef<string | null>(null)
  const queue = useRef<Kind[]>([])
  const falling = useRef(false)

  useEffect(() => {
    const newest = sales[0]
    if (!newest) return
    const previous = seen.current
    seen.current = saleKey(newest)
    // Sales from before the page opened are in the list, but nobody eats them again.
    if (previous === null || previous === seen.current) return

    const fresh = sales.slice(0, sales.findIndex((sale) => saleKey(sale) === previous))
    for (const sale of fresh.reverse()) {
      const seat = seats.findIndex(({ address }) => address === sale.agent)
      // With many payments at once a few acorns are enough.
      if (KINDS[seat] && queue.current.length < 3) queue.current.push(KINDS[seat])
    }
    const next = async () => {
      if (falling.current) return
      falling.current = true
      for (let kind = queue.current.shift(); kind; kind = queue.current.shift()) {
        if (!document.hidden && svg.current) await dropAcorn(svg.current, kind, SEATS[kind], ACORNS)
      }
      falling.current = false
    }
    void next()
  }, [sales, seats])

  return (
    <svg
      ref={svg}
      viewBox="0 0 800 520"
      preserveAspectRatio="xMidYMax slice"
      role="img"
      aria-label="A tree full of acorns. The agents sit below it and eat the acorns that fall."
      className="absolute inset-x-0 bottom-0 mx-auto h-72 w-full max-w-md overflow-visible md:left-auto md:mx-0 md:w-[57%] md:right-[max(0px,calc(50%-680px))] md:max-w-[760px]"
    >
      <circle cx="690" cy="170" r="56" fill="#fff6d2" />
      {/* On tablets it would sit behind the text. */}
      <g className="md:max-lg:hidden">
        <Cloud x={70} y={90} scale={0.8} />
      </g>
      <path d="M-2600 520V470H-1200Q-500 470 0 400Q180 290 400 350T800 300Q890 245 1080 270T1500 340T2600 380V520Z" fill="#a9cf6d" />
      <path d="M60 520Q220 380 460 400T800 380Q880 348 1050 370T1500 420T2600 430V520Z" fill="#7fbf62" />
      <Tree />
      <HangingAcorns at={ACORNS} scale={1.25} />
      <path d="M-2600 520V505H-1200Q-500 505 0 462Q200 420 430 452T800 440Q880 415 1050 430T1500 470T2600 480V520Z" fill="#58ad5f" />
      {seats.slice(0, KINDS.length).map(({ address, resting }, i) => (
        <SeatedPet key={address} kind={KINDS[i]!} place={SEATS[KINDS[i]!]} resting={resting} />
      ))}
      <Acorn x={410} y={472} scale={1.2} />
      <Acorn x={446} y={484} scale={1.2} />
      <g data-sky />
    </svg>
  )
}
