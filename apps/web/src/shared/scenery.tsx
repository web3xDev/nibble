import { Acorn, DRAWINGS, Snore, type Kind } from './Pet.tsx'

const FALL_MS = 1_000

/** Where an animal sits in a scene, and how large it is. */
export type Place = { x: number; y: number; scale: number }

/** Where the mouth is in each drawing. */
const MOUTHS: Record<Kind, [number, number]> = { squirrel: [64, 73], hedgehog: [68, 121], rabbit: [65, 83] }

/** Where acorns hang on the tree, in the tree's own coordinates. */
export const ACORNS: [number, number][] = [
  [300, 214], [352, 176], [412, 140], [470, 196], [534, 158], [400, 232], [560, 238], [474, 264], [334, 262],
]

/** An oak, about 370 wide, that stands at (430, 470). */
export function Tree() {
  return (
    <>
      <path d="M392 470Q412 390 404 280L446 280Q440 390 474 470Z" fill="#7a4a29" />
      <path d="M436 470Q424 380 428 280L446 280Q440 390 474 470Z" fill="#5c361c" />
      <path d="M410 330Q380 300 352 292M438 320Q470 290 500 286" stroke="#7a4a29" strokeWidth="15" fill="none" strokeLinecap="round" />
      <path d="M250 270Q206 218 262 176Q250 108 326 104Q360 40 432 62Q510 38 540 108Q614 118 600 190Q646 246 584 284Q540 332 474 300Q420 334 368 302Q292 326 250 270Z" fill="#3f9a58" />
      <path d="M584 284Q540 332 474 300Q420 334 368 302Q292 326 250 270Q330 290 390 256Q470 290 530 232Q580 220 600 190Q646 246 584 284Z" fill="#2f7f49" />
      <path d="M288 166Q296 130 340 128M368 100Q396 76 430 88" stroke="#74c67d" strokeWidth="12" fill="none" strokeLinecap="round" />
    </>
  )
}

export function Cloud({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${scale})`}
      d="M0 40Q-26 40-26 20Q-26 2-4 2Q6-22 34-18Q58-32 76-6Q106-8 106 18Q106 40 80 40Z"
      fill="#ffeedd"
    />
  )
}

/** Acorns that `dropAcorn` can pick. */
export function HangingAcorns({ at, scale }: { at: [number, number][]; scale: number }) {
  return at.map(([x, y]) => (
    <g key={x} transform={`translate(${x} ${y})`}>
      <g data-acorn>
        <Acorn scale={scale} />
      </g>
    </g>
  ))
}

export function SeatedPet({ kind, place: { x, y, scale }, asleep = false }: { kind: Kind; place: Place; asleep?: boolean }) {
  const [mouthX, mouthY] = MOUTHS[kind]
  return (
    <g data-pet={kind} data-asleep={asleep || undefined}>
      <ellipse cx={x + 68 * scale} cy={y + 138 * scale} rx={74 * scale} ry="10" fill="#3f8f4b" />
      <g transform={`translate(${x} ${y}) scale(${scale})`}>
        <g data-body>
          {DRAWINGS[kind]}
          {asleep && <Snore />}
          <g transform={`translate(${mouthX} ${mouthY})`}>
            <g data-mouth style={{ transform: 'scale(0)' }}>
              <ellipse rx="11" ry="10" fill="#4a1711" />
              <ellipse cy="5" rx="6.5" ry="4" fill="#e8786b" />
            </g>
          </g>
        </g>
      </g>
    </g>
  )
}

/** Drops one of the `HangingAcorns` into an animal's mouth. The scene needs an empty `<g data-sky />` on top. */
export async function dropAcorn(svg: SVGSVGElement, kind: Kind, place: Place, hanging: [number, number][]): Promise<void> {
  const pet = svg.querySelector(`[data-pet=${kind}]`)
  const sky = svg.querySelector('[data-sky]')
  const acorns = [...svg.querySelectorAll('[data-acorn]')]
  if (!pet || !sky) return
  const [mouthX, mouthY] = MOUTHS[kind]
  const toX = place.x + mouthX * place.scale
  const toY = place.y + mouthY * place.scale - 4
  const distance = (i: number) => Math.abs(hanging[i]![0] - toX)
  const nearest = hanging.map((_, i) => i).sort((a, b) => distance(a) - distance(b))
  const picked = nearest[Math.floor(Math.random() * 3)]!
  const [fromX, fromY] = hanging[picked]!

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
