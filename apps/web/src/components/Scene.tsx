import type { Sale } from '@nibble/prices'
import { useEffect, useRef } from 'react'
import { saleKey } from '../lib/demo.ts'
import { Acorn, DRAWINGS, KINDS, type Kind } from './Pet.tsx'

const FALL_MS = 1_000

/** Where each animal sits, and where its mouth is in its own drawing. */
const SEATS: Record<Kind, { x: number; y: number; scale: number; mouth: [number, number] }> = {
  squirrel: { x: 194, y: 324, scale: 1.15, mouth: [64, 73] },
  hedgehog: { x: 486, y: 338, scale: 1.08, mouth: [68, 121] },
  rabbit: { x: 640, y: 346, scale: 0.96, mouth: [65, 83] },
}

const ACORNS: [number, number][] = [
  [300, 214], [352, 176], [412, 140], [470, 196], [534, 158], [400, 232], [560, 238], [474, 264], [334, 262],
]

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
        if (!document.hidden && svg.current) await drop(svg.current, kind)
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
      className="absolute inset-x-0 bottom-0 h-72 w-full overflow-visible md:left-auto md:h-full md:w-[64%]"
    >
      <circle cx="690" cy="170" r="190" fill="#1b5238" />
      <circle cx="690" cy="170" r="56" fill="#ffe3a0" />
      <path d="M-1200 520V470Q-500 470 0 400Q180 290 400 350T800 300H1200V520Z" fill="#1d5a3c" />
      <path d="M60 520Q220 380 460 400T800 380H1200V520Z" fill="#2b7549" />
      <path d="M392 470Q412 390 404 280L446 280Q440 390 474 470Z" fill="#6d4225" />
      <path d="M436 470Q424 380 428 280L446 280Q440 390 474 470Z" fill="#522f19" />
      <path d="M410 330Q380 300 352 292M438 320Q470 290 500 286" stroke="#6d4225" strokeWidth="15" fill="none" strokeLinecap="round" />
      <path d="M250 270Q206 218 262 176Q250 108 326 104Q360 40 432 62Q510 38 540 108Q614 118 600 190Q646 246 584 284Q540 332 474 300Q420 334 368 302Q292 326 250 270Z" fill="#3f9a58" />
      <path d="M584 284Q540 332 474 300Q420 334 368 302Q292 326 250 270Q330 290 390 256Q470 290 530 232Q580 220 600 190Q646 246 584 284Z" fill="#2f7f49" />
      <path d="M288 166Q296 130 340 128M368 100Q396 76 430 88" stroke="#6fbf77" strokeWidth="12" fill="none" strokeLinecap="round" />
      {ACORNS.map(([x, y]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <g data-acorn>
            <Acorn scale={1.25} />
          </g>
        </g>
      ))}
      <path d="M-1200 520V505Q-500 505 0 462Q200 420 430 452T800 440H1200V520Z" fill="#58ad5f" />
      {seats.slice(0, KINDS.length).map(({ address, resting }, i) => {
        const kind = KINDS[i]!
        const { x, y, scale, mouth } = SEATS[kind]
        return (
          <g key={address} data-pet={kind} className={resting ? 'opacity-60 grayscale' : ''}>
            <ellipse cx={x + 68 * scale} cy={y + 138 * scale} rx={74 * scale} ry="10" fill="#3f8f4b" />
            <g transform={`translate(${x} ${y}) scale(${scale})`}>
              <g data-body>
                {DRAWINGS[kind]}
                <g transform={`translate(${mouth[0]} ${mouth[1]})`}>
                  <g data-mouth style={{ transform: 'scale(0)' }}>
                    <ellipse rx="11" ry="10" fill="#4a1711" />
                    <ellipse cy="5" rx="6.5" ry="4" fill="#e8786b" />
                  </g>
                </g>
              </g>
            </g>
          </g>
        )
      })}
      <Acorn x={410} y={472} scale={1.2} />
      <Acorn x={446} y={484} scale={1.2} />
      <g data-sky />
    </svg>
  )
}

/** Drops one acorn from the tree into an animal's mouth. */
async function drop(svg: SVGSVGElement, kind: Kind): Promise<void> {
  const pet = svg.querySelector(`[data-pet=${kind}]`)
  const sky = svg.querySelector('[data-sky]')
  const acorns = [...svg.querySelectorAll('[data-acorn]')]
  if (!pet || !sky) return
  const { x, y, scale, mouth } = SEATS[kind]
  const toX = x + mouth[0] * scale
  const toY = y + mouth[1] * scale - 4
  const byDistance = ACORNS.map((_, i) => i).sort((a, b) => Math.abs(ACORNS[a]![0] - toX) - Math.abs(ACORNS[b]![0] - toX))
  const picked = byDistance[Math.floor(Math.random() * 3)]!
  const [fromX, fromY] = ACORNS[picked]!

  // One group per axis: sideways at an even speed, downwards faster and faster.
  const sideways = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  const down = sideways.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
  const spin = down.appendChild(acorns[picked]!.cloneNode(true) as SVGGElement)
  sky.append(sideways)

  // The tree grows a new one, as the yield keeps coming.
  acorns[picked]!.animate(
    [{ transform: 'scale(0)' }, { transform: 'scale(0)', offset: 0.5 }, { transform: 'scale(1)' }],
    { duration: 2_600, easing: 'ease-out' },
  )
  const chew = [
    ['scale(0)', 0], ['scale(0)', 0.3], ['scale(1)', 0.45], ['scale(1)', 0.62], ['scale(.9, .15)', 0.7],
    ['scale(.9, .55)', 0.78], ['scale(.9, .15)', 0.86], ['scale(.9, .55)', 0.93], ['scale(0)', 1],
  ] as const
  pet.querySelector('[data-mouth]')!.animate(chew.map(([transform, offset]) => ({ transform, offset })), { duration: 1_650 })
  pet.querySelector('[data-body]')!.animate(
    [{ transform: 'translateY(0)' }, { transform: 'translateY(-5px)', offset: 0.4 }, { transform: 'translateY(0)' }],
    { duration: 380, delay: FALL_MS + 60, easing: 'ease-out' },
  )
  const move = { duration: FALL_MS, fill: 'forwards' } as const
  sideways.animate([{ transform: `translateX(${fromX}px)` }, { transform: `translateX(${toX}px)` }], move)
  spin.animate(
    [{ transform: 'rotate(0) scale(1)' }, { transform: 'rotate(25deg) scale(1)', offset: 0.8 }, { transform: 'rotate(0) scale(.45)' }],
    move,
  )
  const landing = down.animate([{ transform: `translateY(${fromY}px)` }, { transform: `translateY(${toY}px)` }], {
    ...move,
    easing: 'cubic-bezier(.5,0,.9,.6)',
  })
  await landing.finished.catch(() => {})
  sideways.remove()
}
