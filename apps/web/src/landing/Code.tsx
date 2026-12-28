import { useState } from 'react'

const EXAMPLES = {
  'Your agent': `const agent = connectAgent({
  vault: 'C...',
  secret: process.env.AGENT_SECRET,
  maxPrice: '0.001',
  // Which account each site may charge for
  merchants: { 'https://prices.example': 'G...' },
})

// Like fetch, but it pays when it has to
const response = await agent.fetch(
  'https://prices.example/v1/prices/BTC-USD',
)`,
  'Your API': `const merchant = new Merchant({
  secret: process.env.MERCHANT_SECRET,
  token: 'C...',
  store: sqliteStore('payments.db'),
  challengeSecret: process.env.CHALLENGE_SECRET,
})

// Charge 0.001 USDC, then answer
const payment = await merchant.charge(request, '0.001')
return payment.paid
  ? payment.respond(Response.json(data))
  : payment.response`,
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
      <pre tabIndex={0} className="overflow-x-auto rounded-b-2xl rounded-tr-2xl bg-[#0b2a1c] px-4 py-5 text-[13px] leading-relaxed text-[#e5f1e6] sm:min-h-85 sm:px-6 sm:text-[15px]">
        {EXAMPLES[shown].split(/(^ *\/\/.*|\b(?:const|await|new|return)\b)/m).map((part, i) => (
          <span key={i} className={part.trimStart().startsWith('//') ? 'text-[#8fb39b]' : i % 2 ? 'text-sky' : ''}>
            {part}
          </span>
        ))}
      </pre>
    </div>
  )
}
