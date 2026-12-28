import { useEffect, useRef } from 'react'
import { Acorn, type Kind } from '../shared/Pet.tsx'
import { ACORNS, HangingAcorns, SeatedPet, Tree, dropAcorn, type Place } from '../shared/scenery.tsx'

const TREE_SCALE = 1.1
const EVERY_MS = 2_400

const HANGING = ACORNS.map(([x, y]): [number, number] => [(x - 430) * TREE_SCALE + 600, (y - 470) * TREE_SCALE + 478])

const PLACES: [Kind, Place][] = [
  ['squirrel', { x: 368, y: 322, scale: 1.28 }],
  ['hedgehog', { x: 690, y: 336, scale: 1.2 }],
  ['rabbit', { x: 222, y: 326, scale: 1.12 }],
]

const CLOUDS = [[110, 120, 1.2], [1010, 40, 0.8], [-140, 20, 1], [1290, 190, 1.1]] as const

/** The hero picture. The land runs far past both sides, so it fills any screen. */
export function Orchard({ className }: { className: string }) {
  const svg = useRef<SVGSVGElement>(null)
  useEffect(() => {
    let turn = 0
    const next = () => {
      const [kind, place] = PLACES[turn++ % PLACES.length]!
      if (!document.hidden && svg.current) void dropAcorn(svg.current, kind, place, HANGING)
    }
    const first = setTimeout(next, 700)
    const timer = setInterval(next, EVERY_MS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [])

  return (
    <svg
      ref={svg}
      viewBox="190 0 820 520"
      preserveAspectRatio="xMidYMax meet"
      role="img"
      aria-label="An oak full of acorns. A rabbit, a squirrel and a hedgehog catch the ones that fall."
      className={`overflow-visible ${className}`}
    >
      <circle cx="985" cy="170" r="74" fill="#fff0b3" />
      {CLOUDS.map(([x, y, scale]) => (
        <path
          key={x}
          transform={`translate(${x} ${y}) scale(${scale})`}
          d="M0 40Q-26 40-26 20Q-26 2-4 2Q6-22 34-18Q58-32 76-6Q106-8 106 18Q106 40 80 40Z"
          fill="#fff3c4"
        />
      ))}
      <path d="M-3000 520V360Q-500 300 0 360Q200 250 460 330T900 300T1200 330Q1700 260 4200 350V520Z" fill="#a9cf6d" />
      <path d="M-3000 520V430Q-400 370 100 410Q400 340 700 400T1200 380Q1700 350 4200 420V520Z" fill="#7fbf62" />
      <g transform={`translate(600 478) scale(${TREE_SCALE}) translate(-430 -470)`}>
        <Tree />
      </g>
      <HangingAcorns at={HANGING} scale={1.4} />
      <path d="M-3000 520V470Q-300 440 200 462Q520 440 700 460T1200 452Q1800 440 4200 470V520Z" fill="#58ad5f" />
      {PLACES.map(([kind, place]) => (
        <SeatedPet key={kind} kind={kind} place={place} />
      ))}
      <Acorn x={596} y={476} scale={1.4} />
      <Acorn x={640} y={488} scale={1.4} />
      <g data-sky />
    </svg>
  )
}
