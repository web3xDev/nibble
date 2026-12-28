import type { ReactNode } from 'react'
import { Acorn, DRAWINGS } from '../shared/Pet.tsx'
import { ACORNS, Tree } from '../shared/scenery.tsx'

function Raccoon() {
  return (
    <>
      <path d="M96 138C140 136 142 92 124 78C110 70 98 82 104 96C108 110 100 116 90 122Z" fill="#6c7480" />
      <path d="M127 82L107 91M131 98L108 103M126 116L104 114" stroke="#333a45" strokeWidth="8" />
      <path d="M30 138Q28 90 64 90Q100 90 98 138Z" fill="#7c8592" />
      <path d="M46 138Q44 106 64 106Q84 106 82 138Z" fill="#c4cad3" />
      <circle cx="38" cy="34" r="13" fill="#5b636f" />
      <circle cx="90" cy="34" r="13" fill="#5b636f" />
      <circle cx="38" cy="35" r="6.5" fill="#d9dfe8" />
      <circle cx="90" cy="35" r="6.5" fill="#d9dfe8" />
      <path d="M26 62Q28 28 64 28Q100 28 102 62Q100 94 64 94Q28 94 26 62Z" fill="#8f98a5" />
      <path d="M27 66Q36 44 64 52Q92 44 101 66Q90 80 64 68Q38 80 27 66Z" fill="#2c323c" />
      <path d="M44 78Q50 66 64 66Q78 66 84 78Q80 94 64 94Q48 94 44 78Z" fill="#e9edf2" />
      <path d="M60 30H68L66 50H62Z" fill="#5b636f" />
      <ellipse cx="48" cy="60" rx="6.4" ry="7" fill="#fff" />
      <ellipse cx="80" cy="60" rx="6.4" ry="7" fill="#fff" />
      <circle cx="51" cy="61" r="3.6" fill="#17191d" />
      <circle cx="83" cy="61" r="3.6" fill="#17191d" />
      <ellipse cx="64" cy="75" rx="5.5" ry="4.2" fill="#17191d" />
      <path d="M57 86Q64 82 71 86" fill="none" stroke="#17191d" strokeWidth="2.2" strokeLinecap="round" />
    </>
  )
}

/** A thief in front of a vault that stays shut. */
export function Heist() {
  return (
    <svg viewBox="0 0 500 400" preserveAspectRatio="xMidYMax slice" role="img" aria-label="A sad raccoon in front of a locked vault" className="block size-full">
      <rect x="250" y="70" width="230" height="250" rx="26" fill="#8792a3" />
      <rect x="238" y="62" width="230" height="250" rx="26" fill="#a9b3c2" />
      <rect x="258" y="82" width="190" height="210" rx="16" fill="#c3ccd8" />
      <circle cx="353" cy="187" r="56" fill="#8792a3" />
      <circle cx="353" cy="187" r="42" fill="#dde3eb" />
      <path d="M353 153V221M319 187H387" stroke="#5f6b7d" strokeWidth="11" strokeLinecap="round" />
      <circle cx="353" cy="187" r="13" fill="#5f6b7d" />
      <path d="M-200 400V322Q100 296 260 312T800 306V400Z" fill="#58ad5f" />
      <ellipse cx="156" cy="338" rx="118" ry="13" fill="#3f8f4b" />
      <g transform="translate(28 72) scale(1.93)">
        <Raccoon />
      </g>
    </svg>
  )
}

function StepPicture({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 400 230" preserveAspectRatio="xMidYMax slice" aria-hidden="true" className="block h-50 w-full lg:h-57">
      <path d="M-200 230V190Q90 166 200 182T600 178V230Z" fill="#8fc77a" />
      {children}
    </svg>
  )
}

function Coin({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <>
      <circle cx={x + 4} cy={y + 4} r={r} fill="#1b4f96" />
      <circle cx={x} cy={y} r={r} fill="#2f77d0" />
      <circle cx={x} cy={y} r={r * 0.76} fill="none" stroke="#fff" strokeWidth="3" />
      <text x={x} y={y + r * 0.34} textAnchor="middle" fontSize={r} fill="#fff" className="font-display font-bold">$</text>
    </>
  )
}

/** The same coin, as large as the text it stands in. */
export const InlineCoin = () => (
  <svg viewBox="0 0 54 54" className="mr-[0.14em] inline-block size-[1.3em] align-[-0.3em]" aria-hidden="true">
    <Coin x={25} y={25} r={24} />
  </svg>
)

export const Planting = () => (
  <StepPicture>
    <path d="M150 190Q200 160 250 190Z" fill="#7a4a29" />
    <path d="M200 176Q198 150 200 128" stroke="#2f7f49" strokeWidth="7" fill="none" strokeLinecap="round" />
    <path d="M200 140Q168 140 160 112Q194 108 200 140Z" fill="#3f9a58" />
    <path d="M200 130Q230 126 238 98Q204 98 200 130Z" fill="#58ad5f" />
    <Coin x={96} y={112} r={25} />
    <Coin x={306} y={82} r={21} />
    <Coin x={262} y={140} r={16} />
  </StepPicture>
)

export const Growing = () => (
  <StepPicture>
    <g transform="translate(200 202) scale(.45) translate(-430 -470)">
      <Tree />
      {ACORNS.slice(0, 7).map(([x, y]) => (
        <Acorn key={x} x={x} y={y} scale={1.9} />
      ))}
    </g>
  </StepPicture>
)

/** A market stall that sells data, 116 wide. */
export function Stall() {
  return (
    <>
      <path d="M4 62V150M112 62V150" stroke="#7a4a29" strokeWidth="7" />
      <rect x="4" y="56" width="108" height="50" fill="#5c361c" />
      <rect x="30" y="68" width="56" height="36" rx="5" fill="#fff" />
      <text x="58" y="93" textAnchor="middle" fontSize="24" fill="#17301f" className="font-display font-bold">{'{ }'}</text>
      <rect x="-4" y="104" width="124" height="52" rx="5" fill="#a8683a" />
      <rect x="-9" y="99" width="134" height="12" rx="6" fill="#7a4a29" />
      {[0, 1, 2, 3, 4].map((stripe) => (
        <path key={stripe} d={`M${stripe * 26 - 7} 30H${stripe * 26 + 19}V49A13 13 0 0 1 ${stripe * 26 - 7} 49Z`} fill={stripe % 2 ? '#fff' : '#d9523a'} />
      ))}
      <rect x="24" y="4" width="68" height="32" rx="9" fill="#fff" stroke="#5c361c" strokeWidth="3.5" />
      <text x="58" y="28" textAnchor="middle" fontSize="23" fill="#17301f" className="font-display font-bold">API</text>
    </>
  )
}

export const Spending = () => (
  <StepPicture>
    <g transform="translate(20 20) scale(.9)">
      <g transform="translate(182 60) scale(-1 1)">{DRAWINGS.squirrel}</g>
      <g transform="translate(218 42)">
        <Stall />
      </g>
      <path d="M160 118Q184 66 216 122" fill="none" stroke="#5c361c" strokeWidth="3" strokeDasharray="1 8" strokeLinecap="round" />
      <Acorn x={186} y={90} scale={1.35} />
    </g>
  </StepPicture>
)
