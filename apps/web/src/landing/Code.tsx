import { useState } from 'react'
import { Acorn, Pet } from '../shared/Pet.tsx'
import { Sentence } from '../shared/Sentence.tsx'
import { Snippet } from '../shared/Snippet.tsx'
import { Stall } from '../shared/Stall.tsx'
import { GITHUB } from '../shared/links.ts'

const SELL = `const merchant = new Merchant({
  secret, token, store,
})

// Every answer costs 0.001 USDC
const api = merchant.sell('0.001', answer)`

const EXAMPLES = [
  {
    name: 'Your agent pays',
    picture: <Pet kind="rabbit" blinking className="h-19 sm:h-24" />,
    hop: 'animate-throw',
    how: (
      <div className="p-4 pb-6 sm:p-6">
        <Sentence className="text-[17px] sm:text-xl" />
        <p className="mt-5 text-[15px] text-soft">
          Building your own agent? <a href={`${GITHUB}#in-your-own-code`} className="font-semibold text-ink link">Use the SDK</a>
        </p>
      </div>
    ),
  },
  {
    name: 'Your API gets paid',
    picture: (
      <svg viewBox="-10 2 136 154" className="h-21 sm:h-27" aria-hidden="true">
        <Stall />
      </svg>
    ),
    hop: 'animate-catch',
    how: <Snippet code={SELL} className="px-4 py-5 text-[12.5px] sm:px-6 sm:text-base" />,
  },
]

export function Code() {
  const [shown, setShown] = useState(0)
  return (
    <div>
      {/* The key starts the acorn and the hop again together. */}
      <div key={shown} className="relative grid grid-cols-2" aria-hidden="true">
        {EXAMPLES.map(({ name, picture, hop }, i) => (
          <div key={name} onClick={() => setShown(i)} className="flex cursor-pointer items-end justify-center">
            <div className={`origin-bottom ${shown === i ? hop : ''}`}>{picture}</div>
          </div>
        ))}
        <Payment />
      </div>
      <div className="overflow-hidden rounded-[1.4rem] bg-cream text-ink">
        <div className="grid grid-cols-2">
          {EXAMPLES.map(({ name }, i) => (
            <button
              key={name}
              type="button"
              aria-pressed={shown === i}
              onClick={() => setShown(i)}
              className="border-b-3 border-line px-2 py-3 text-[15px] font-semibold text-soft hover:bg-honey/40 aria-pressed:border-forest aria-pressed:text-ink sm:text-base"
            >
              {name}
            </button>
          ))}
        </div>
        {EXAMPLES[shown]!.how}
      </div>
    </div>
  )
}

const FLIGHT = 'M4 50Q100-14 196 50'
/** As long as the animations of the agent and the API, `throw` and `catch`. */
const FLIGHT_TIME = '2.8s'

/** An acorn on its way from the agent to the API. */
function Payment() {
  return (
    <svg viewBox="0 0 200 60" className="pointer-events-none absolute top-2 left-[34%] w-[32%] overflow-visible">
      <path d={FLIGHT} fill="none" stroke="#ffe7b0" strokeWidth="3.5" strokeDasharray="2 11" strokeLinecap="round" />
      <g>
        <Acorn scale={1.15} />
        <animateMotion path={FLIGHT} dur={FLIGHT_TIME} keyPoints="0;0;1;1" keyTimes="0;0.1;0.55;1" calcMode="linear" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;0.1;0.52;0.58;1" dur={FLIGHT_TIME} repeatCount="indefinite" />
      </g>
    </svg>
  )
}
