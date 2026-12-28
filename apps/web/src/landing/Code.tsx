import { useState } from 'react'
import { Snippet } from '../shared/Snippet.tsx'

const EXAMPLES = {
  'Your agent': `const agent = connectAgent({
  vault, secret, maxPrice, merchants,
})

// Like fetch, but it pays when it has to
const response = await agent.fetch(url)`,
  'Your API': `const merchant = new Merchant({
  secret, token, store,
})

// Every answer costs 0.001 USDC
const handle = merchant.sell('0.001', answer)`,
}

type Example = keyof typeof EXAMPLES

export function Code() {
  const [shown, setShown] = useState<Example>('Your agent')
  return (
    <div>
      <div className="flex gap-1.5">
        {(Object.keys(EXAMPLES) as Example[]).map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={shown === name}
            onClick={() => setShown(name)}
            className="min-h-11 rounded-t-xl px-4.5 font-semibold aria-pressed:bg-cream aria-pressed:text-ink"
          >
            {name}
          </button>
        ))}
      </div>
      <Snippet code={EXAMPLES[shown]} className="rounded-b-2xl rounded-tr-2xl px-4 py-5 text-[13px] sm:px-6 sm:text-base" />
    </div>
  )
}
