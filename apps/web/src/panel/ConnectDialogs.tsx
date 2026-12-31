import { useState } from 'react'
import { CopyLine } from '../shared/CopyLine.tsx'
import { BACKDROP, Pet, type Kind } from '../shared/Pet.tsx'
import { Sentence } from '../shared/Sentence.tsx'
import { Snippet } from '../shared/Snippet.tsx'
import { Step } from '../shared/Step.tsx'
import { GUIDE } from '../shared/links.ts'
import { Button, CopyButton, Dialog } from './ui.tsx'

type Merchant = { address: string; price: string }

/** The first question for a new agent. The answer decides how it gets its key. */
export function ChooseDialog({ onClaude, onCode, onClose }: { onClaude: () => void; onCode: () => void; onClose: () => void }) {
  return (
    <Dialog title="Add agent" onClose={onClose}>
      <p className="mt-1 text-soft">Where does it run?</p>
      <div className="mt-4 mb-5 grid grid-cols-2 gap-3">
        <Choice kind="squirrel" name="Claude Code" hint="Paste one sentence" onClick={onClaude} />
        <Choice kind="hedgehog" name="My own code" hint="Use the SDK" onClick={onCode} />
      </div>
      <Button className="w-full" onClick={onClose}>Cancel</Button>
    </Dialog>
  )
}

function Choice({ kind, name, hint, onClick }: { kind: Kind; name: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-[1.25rem] border-2 border-line p-2 pb-3.5 hover:bg-cream">
      <span className={`flex h-30 items-end justify-center overflow-hidden rounded-2xl ${BACKDROP[kind]}`}>
        <Pet kind={kind} blinking className="h-25" />
      </span>
      <span className="mt-3 block font-semibold">{name}</span>
      <span className="block text-[15px] text-soft">{hint}</span>
    </button>
  )
}

/** Claude Code makes its own key and asks for a budget with a link. */
export function ClaudeDialog({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  return (
    <Dialog title="Add Claude Code" onClose={onClose}>
      <div className="mt-5">
        <Step number={1}>Paste this into Claude Code</Step>
        <Sentence />
      </div>
      <div className="mt-6 mb-6">
        <Step number={2}>Open the link it gives you</Step>
        <p className="mt-1 ml-9.5 text-[15px] text-soft">There you set its budget.</p>
      </div>
      <Button className="w-full" onClick={onBack}>Back</Button>
    </Dialog>
  )
}

/** Code that runs as it is: it buys a price from the merchant behind this site. */
const codeFor = (vault: string, { address, price }: Merchant, site: string) => `import { connectAgent, sqliteStore } from 'nibble-agents'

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

type CodeProps = {
  name: string
  /** Only right after the agent was added. Nobody else has this key. */
  secret?: string
  vault: string
  /** Missing while the prices service cannot be reached. */
  merchant?: Merchant
  onClose: () => void
}

/** What an agent needs that its owner builds. */
export function CodeDialog({ name, secret, vault, merchant, onClose }: CodeProps) {
  const [saved, setSaved] = useState(!secret)
  const [warned, setWarned] = useState(false)
  const code = merchant && codeFor(vault, merchant, location.origin)
  // Asks once. A browser that cannot copy must not keep the window open forever.
  const close = () => (saved || warned ? onClose() : setWarned(true))
  return (
    // The key brings the window back when Escape has closed it.
    <Dialog key={String(warned)} title={secret ? `${name} is added` : `Code for ${name}`} onClose={close}>
      <div className="mt-5">
        <Step number={1}>{secret ? 'Save its secret key in a .env file' : 'Put its secret key in a .env file'}</Step>
        {secret ? (
          <>
            <CopyLine text={`AGENT_SECRET=${secret}`} onCopied={() => setSaved(true)}>
              <code className="block truncate text-[13px]">AGENT_SECRET={secret}</code>
            </CopyLine>
            <p className="mt-2 text-[15px] text-soft">You only see it once.</p>
          </>
        ) : (
          <p className="mt-1 ml-9.5 text-[15px] text-soft">You saw it when you added the agent. Name it AGENT_SECRET.</p>
        )}
      </div>
      {code && (
        <div className="mt-6">
          <Step number={2}>Put this in your code</Step>
          <Snippet code={code} className="mt-2.5 max-h-[28vh] rounded-2xl p-4 text-[13px]" />
          <a className="mt-3 inline-block text-[15px] font-semibold link" href={`${GUIDE}#code-an-agent-that-pays`} target="_blank" rel="noreferrer">How to set it up</a>
        </div>
      )}
      {warned && !saved && <p role="alert" className="mt-4 font-semibold text-stop">Copy the secret key first. You cannot see it again.</p>}
      <div className="mt-5 grid grid-flow-col auto-cols-fr gap-2.5">
        {code && <CopyButton look="plain" text={code} label="Copy code" />}
        <Button onClick={close}>{secret ? 'Done' : 'Close'}</Button>
      </div>
    </Dialog>
  )
}
