import type { JSX } from 'react'

export const KINDS = ['squirrel', 'hedgehog', 'rabbit'] as const
export type Kind = (typeof KINDS)[number]

/** Background behind each animal, on cards and in the payment list. */
export const BACKDROP: Record<Kind, string> = {
  squirrel: 'bg-[#ffd9a8]',
  hedgehog: 'bg-[#cfe6c4]',
  rabbit: 'bg-[#ffd3ce]',
}

export function Acorn({ x = 0, y = 0, scale = 1 }: { x?: number; y?: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d="M-9 0Q-9 14 0 19Q9 14 9 0Z" fill="#f6b73c" />
      <path d="M3 0Q5 11 0 19Q9 14 9 0Z" fill="#dd9420" />
      <path d="M-11 1Q-11-9 0-9Q11-9 11 1Z" fill="#7d4a23" />
      <path d="M0-8V-14" stroke="#7d4a23" strokeWidth="3" strokeLinecap="round" />
    </g>
  )
}

function Eyes({ x, y }: { x: number; y: number }) {
  return [x - 16.25, x + 16.25].map((eye) => (
    <g key={eye}>
      <g className="origin-center [transform-box:fill-box] in-data-asleep:hidden in-data-blinking:animate-blink">
        <ellipse cx={eye} cy={y} rx="4.6" ry="5.6" fill="#22160f" />
        <circle cx={eye + 1.8} cy={y - 2} r="1.7" fill="#fff" />
      </g>
      <path
        d={`M${eye - 6} ${y}Q${eye} ${y + 6} ${eye + 6} ${y}`}
        fill="none"
        stroke="#22160f"
        strokeWidth="2.6"
        strokeLinecap="round"
        className="hidden in-data-asleep:block"
      />
    </g>
  ))
}

/** Rises from the head of a sleeping animal. */
export function Snore() {
  return [0, 1, 2].map((i) => (
    <text
      key={i}
      x={106 + i * 10}
      y={42 - i * 15}
      fontSize={14 + i * 5}
      fill="#5c361c"
      className="animate-snore font-display font-bold"
      style={{ animationDelay: `${i * 0.4}s` }}
    >
      z
    </text>
  ))
}

function Smile({ x, y }: { x: number; y: number }) {
  const d = `M${x - 6} ${y + 5}Q${x - 3} ${y + 9} ${x} ${y + 5}Q${x + 3} ${y + 9} ${x + 6} ${y + 5}`
  return <path d={d} fill="none" stroke="#22160f" strokeWidth="2" strokeLinecap="round" />
}

/** The animals, drawn on a 136 by 138 canvas. */
export const DRAWINGS: Record<Kind, JSX.Element> = {
  squirrel: (
    <>
      <path d="M92 138C140 134 146 88 126 66C112 50 90 58 94 74C97 86 110 82 109 92C108 106 88 104 82 122Z" fill="#a94f1c"/>
      <path d="M98 130C126 122 132 94 120 78C113 69 101 70 102 76C105 82 118 84 116 98C113 112 98 112 98 130Z" fill="#d9772f"/>
      <path d="M32 138Q30 88 64 88Q98 88 96 138Z" fill="#c9622a"/>
      <path d="M46 138Q44 102 64 102Q84 102 82 138Z" fill="#fbe6cd"/>
      <path d="M36 40L33 10L56 28ZM92 40L95 10L72 28Z" fill="#a94f1c"/>
      <path d="M30 60Q30 24 64 24Q98 24 98 60Q98 92 64 92Q30 92 30 60Z" fill="#d9772f"/>
      <path d="M40 70Q40 56 52 58Q64 62 76 58Q88 56 88 70Q86 90 64 90Q42 90 40 70Z" fill="#fbe6cd"/>
      <Eyes x={64} y={54} />
      <ellipse cx="64" cy="66" rx="5" ry="3.8" fill="#4a2413"/>
      <Smile x={64} y={66} />
      <Acorn x={64} y={108} scale={1.15} />
      <ellipse cx="50" cy="116" rx="8" ry="6.5" fill="#a94f1c"/>
      <ellipse cx="78" cy="116" rx="8" ry="6.5" fill="#a94f1c"/>
    </>
  ),
  hedgehog: (
    <>
      <path d="M12 138L18 120L6 112L18 102L8 88L24 84L18 66L34 66L34 48L50 54L58 38L70 50L84 38L88 54L104 50L104 66L120 68L114 84L128 92L116 104L128 116L116 122L122 138Z" fill="#5b3b28"/>
      <path d="M26 138Q22 66 68 66Q112 66 110 138Z" fill="#7b523a"/>
      <path d="M36 138Q34 84 68 84Q102 84 100 138Z" fill="#f2d8b6"/>
      <circle cx="38" cy="84" r="9" fill="#d3a679"/>
      <circle cx="98" cy="84" r="9" fill="#d3a679"/>
      <Eyes x={68} y={102} />
      <ellipse cx="68" cy="114" rx="6.5" ry="5" fill="#2a1a12"/>
      <Smile x={68} y={116} />
      <circle cx="44" cy="114" r="5" fill="#eeb495"/>
      <circle cx="92" cy="114" r="5" fill="#eeb495"/>
    </>
  ),
  rabbit: (
    <>
      <path d="M46 52Q30 0 46-4Q62-2 62 48ZM84 52Q100 0 84-4Q68-2 68 48Z" fill="#c9d3dc"/>
      <path d="M50 44Q41 10 47 6Q55 12 57 44ZM80 44Q89 10 83 6Q75 12 73 44Z" fill="#eeaaa6"/>
      <path d="M32 138Q30 92 65 92Q100 92 98 138Z" fill="#b5c1cc"/>
      <path d="M48 138Q46 108 65 108Q84 108 82 138Z" fill="#fff"/>
      <path d="M31 68Q31 36 65 36Q99 36 99 68Q99 98 65 98Q31 98 31 68Z" fill="#dbe3ea"/>
      <path d="M44 80Q46 70 65 72Q84 70 86 80Q84 96 65 96Q46 96 44 80Z" fill="#fff"/>
      <Eyes x={65} y={64} />
      <path d="M60 74H70L65 80Z" fill="#d9716c"/>
      <Smile x={65} y={77} />
      <path d="M61 86H69V92H61Z" fill="#fff" stroke="#c9d3dc"/>
      <circle cx="42" cy="78" r="5" fill="#f3bcb7"/>
      <circle cx="88" cy="78" r="5" fill="#f3bcb7"/>
    </>
  ),
}

type PetProps = { kind: Kind; className?: string; asleep?: boolean; blinking?: boolean }

export function Pet({ kind, className, asleep = false, blinking = false }: PetProps) {
  return (
    <svg
      viewBox="0 -8 136 146"
      className={`overflow-visible ${className ?? ''}`}
      aria-hidden="true"
      data-asleep={asleep || undefined}
      data-blinking={blinking || undefined}
    >
      {DRAWINGS[kind]}
      {asleep && <Snore />}
    </svg>
  )
}
