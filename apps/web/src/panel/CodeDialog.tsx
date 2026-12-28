import { useState } from 'react'
import { GITHUB } from '../shared/links.ts'
import { Snippet } from '../shared/Snippet.tsx'
import { Button, Dialog } from './ui.tsx'

type Props = { vault: string; merchant: { address: string; price: string }; onClose: () => void }

/** Code that runs as it is: it buys a price from the merchant behind this site. */
const codeFor = (vault: string, { address, price }: Props['merchant'], site: string) => `import { connectAgent } from '@nibble/agent'
import { sqliteStore } from '@nibble/core/store'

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
  const [copied, setCopied] = useState(false)
  const code = codeFor(vault, merchant, location.origin)
  const copy = async () => {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2_000)
  }
  return (
    <Dialog wide title="Connect your agent" onClose={onClose}>
      <p className="mt-2 text-soft">
        Add your agent here first, then put this in its code. Your vault is already filled in, and it buys a live price as a first test.{' '}
        <a className="font-semibold text-ink underline" href={`${GITHUB}#use-it`} target="_blank" rel="noreferrer">How to set it up</a>
      </p>
      <Snippet code={code} className="my-4 max-h-[50vh] rounded-2xl p-4 text-[13px]" />
      <div className="grid grid-cols-2 gap-2.5">
        <Button onClick={onClose}>Close</Button>
        <Button look="main" onClick={copy}>
          <span aria-live="polite">{copied ? 'Copied' : 'Copy code'}</span>
        </Button>
      </div>
    </Dialog>
  )
}
