import { useState } from 'react'
import { CopyLine } from '../shared/CopyLine.tsx'
import { GUIDE } from '../shared/links.ts'
import { Sentence } from '../shared/Sentence.tsx'
import { Snippet } from '../shared/Snippet.tsx'
import { Button, CopyButton, Dialog } from './ui.tsx'

type Props = { name: string; vault: string; merchant: { address: string; price: string }; onClose: () => void }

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

/** For an agent that has a budget already. Its key is only with the owner, who saw it once. */
export function ConnectDialog({ name, vault, merchant, onClose }: Props) {
  const code = codeFor(vault, merchant, location.origin)
  return (
    <Dialog wide title={`Connect ${name}`} onClose={onClose}>
      <p className="mt-2 text-soft">Save its secret key in a .env file first. Then choose one:</p>
      <h3 className="mt-5 text-lg">Claude Code or a similar agent</h3>
      <p className="text-[15px] text-soft">Paste this into it, in the folder with the .env file.</p>
      <Sentence hasKey />
      <h3 className="mt-6 text-lg">Your own code</h3>
      <p className="text-[15px] text-soft">
        Use the SDK. <a className="font-semibold text-ink link" href={`${GUIDE}#code-an-agent-that-pays`} target="_blank" rel="noreferrer">How to set it up</a>
      </p>
      <Snippet code={code} className="mt-2.5 mb-4 max-h-[26vh] rounded-2xl p-4 text-[13px]" />
      <div className="grid grid-cols-2 gap-2.5">
        <CopyButton look="plain" text={code} label="Copy code" />
        <Button onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  )
}

/** The key of an agent that was just added. Nobody else has it. */
export function KeyDialog({ name, secret, onClose }: { name: string; secret: string; onClose: () => void }) {
  const [saved, setSaved] = useState(false)
  const [warned, setWarned] = useState(false)
  // Asks once. A browser that cannot copy must not keep the window open forever.
  const close = () => (saved || warned ? onClose() : setWarned(true))
  return (
    // The key brings the window back when Escape has closed it.
    <Dialog key={String(warned)} title={`${name} is added`} onClose={close}>
      <p className="mt-2 text-soft">This is its secret key. Your agent needs it to pay. You only see it once.</p>
      <CopyLine text={`AGENT_SECRET=${secret}`} onCopied={() => setSaved(true)}>
        <code className="block truncate text-[13px]">AGENT_SECRET={secret}</code>
      </CopyLine>
      {warned && !saved && <p role="alert" className="mt-4 font-semibold text-stop">Copy the secret key first. You cannot see it again.</p>}
      <Button className="mt-5 w-full" onClick={close}>Done</Button>
    </Dialog>
  )
}
