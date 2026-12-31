import { GUIDE } from '../shared/links.ts'
import { Sentence } from '../shared/Sentence.tsx'
import { Snippet } from '../shared/Snippet.tsx'
import { Button, CopyButton, Dialog } from './ui.tsx'

type Props = { vault: string; merchant: { address: string; price: string }; onClose: () => void }

/** Code that runs as it is: it buys a price from the merchant behind this site. */
const codeFor = (vault: string, { address, price }: Props['merchant'], site: string) => `import { connectAgent, sqliteStore } from 'nibble-agents'

const agent = connectAgent({
  vault: '${vault}',
  // The secret key of the agent's own account, never yours
  secret: process.env.AGENT_SECRET!,
  maxPrice: '${price}',
  // Who each site may charge for
  merchants: { '${site}': '${address}' },
  // Remembers open channels after a restart
  store: sqliteStore('agent.db'),
})

const response = await agent.fetch('${site}/v1/prices/BTC-USD')
console.log(await response.json())
`

export function CodeDialog({ vault, merchant, onClose }: Props) {
  const code = codeFor(vault, merchant, location.origin)
  return (
    <Dialog wide title="Connect your agent" onClose={onClose}>
      <div className="mt-4">
        <Sentence />
      </div>
      <p className="mt-6 text-[15px] text-soft">
        <b className="font-semibold text-ink">Building your own agent?</b> Add it first, then use this code.{' '}
        <a className="font-semibold text-ink link" href={`${GUIDE}#code-an-agent-that-pays`} target="_blank" rel="noreferrer">How to set it up</a>
      </p>
      <Snippet code={code} className="mt-2 mb-4 max-h-[32vh] rounded-2xl p-4 text-[13px]" />
      <div className="grid grid-cols-2 gap-2.5">
        <CopyButton look="plain" text={code} label="Copy code" />
        <Button onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  )
}
