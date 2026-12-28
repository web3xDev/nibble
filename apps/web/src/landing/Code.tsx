import { useState } from 'react'
import { Pet } from '../shared/Pet.tsx'
import { Snippet } from '../shared/Snippet.tsx'
import { Stall } from '../shared/Stall.tsx'

const EXAMPLES = [
  {
    name: 'Your agent',
    role: 'pays for answers',
    picture: <Pet kind="rabbit" blinking className="h-10 shrink-0 sm:h-12" />,
    code: `const agent = connectAgent({
  vault, secret, maxPrice, merchants,
})

// Like fetch, but it pays when it has to
const response = await agent.fetch(url)`,
  },
  {
    name: 'Your API',
    role: 'gets paid',
    picture: (
      <svg viewBox="-10 2 136 156" className="h-10 shrink-0 sm:h-12" aria-hidden="true">
        <Stall />
      </svg>
    ),
    code: `const merchant = new Merchant({
  secret, token, store,
})

// Every answer costs 0.001 USDC
const api = merchant.sell('0.001', answer)`,
  },
]

export function Code() {
  const [shown, setShown] = useState(0)
  return (
    <div>
      <div className="mb-3.5 grid grid-cols-2 gap-2.5">
        {EXAMPLES.map(({ name, role, picture }, i) => (
          <button
            key={name}
            type="button"
            aria-pressed={shown === i}
            onClick={() => setShown(i)}
            className="flex items-center gap-2 rounded-2xl border-2 border-white/40 px-2.5 py-2.5 text-left leading-tight hover:border-white hover:bg-white/10 aria-pressed:border-cream aria-pressed:bg-cream aria-pressed:text-ink sm:gap-3.5 sm:px-4.5"
          >
            {picture}
            <span>
              <b className="block">{name}</b>
              <span className="text-[13px] sm:text-sm">{role}</span>
            </span>
          </button>
        ))}
      </div>
      <Snippet code={EXAMPLES[shown]!.code} className="rounded-2xl px-4 py-5 text-[12.5px] sm:px-6 sm:text-base" />
    </div>
  )
}
