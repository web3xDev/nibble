import { useState } from 'react'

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
            className="min-h-11 rounded-t-xl px-4.5 font-semibold text-mist aria-pressed:bg-[#0b2a1c] aria-pressed:text-white"
          >
            {name}
          </button>
        ))}
      </div>
      <pre tabIndex={0} className="overflow-x-auto rounded-b-2xl rounded-tr-2xl bg-[#0b2a1c] px-4 py-5 text-[13px] leading-relaxed text-[#e5f1e6] sm:px-6 sm:text-base">
        {EXAMPLES[shown].split(/(^ *\/\/.*|\b(?:const|await|new|return)\b)/m).map((part, i) => (
          <span key={i} className={part.trimStart().startsWith('//') ? 'text-[#8fb39b]' : i % 2 ? 'text-sky' : ''}>
            {part}
          </span>
        ))}
      </pre>
    </div>
  )
}
