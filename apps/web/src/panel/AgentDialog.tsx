import type { AgentRecord, AgentRules } from '@nibble/core'
import { StrKey } from '@stellar/stellar-sdk'
import { useState, type FormEvent } from 'react'
import { parseAmount, plain } from './format.ts'
import { MAX_NAME, type Invitation } from './invitation.ts'
import { Button, Dialog, Field } from './ui.tsx'

/** Without an address, the agent needs a new account. */
export type AgentForm = { address?: string; name: string; rules: AgentRules }

type Props = {
  /** The agent to change, or none to add one. */
  agent?: AgentRecord
  name?: string
  /** An agent that asked to be added. */
  invited?: Invitation
  /** Yield share that no agent has yet, in basis points. */
  freeBps: number
  suggestedMerchant?: string
  onSave: (form: AgentForm) => void
  onRemove?: () => void
  onShowCode?: () => void
  /** Returns to the question before this one. */
  onBack?: () => void
  onClose: () => void
}

export function AgentDialog({ agent, name: oldName = '', invited, freeBps, suggestedMerchant = '', onSave, onRemove, onShowCode, onBack, onClose }: Props) {
  const [name, setName] = useState(invited?.name ?? oldName)
  const [address, setAddress] = useState(agent?.address ?? invited?.address ?? '')
  const [share, setShare] = useState(String((agent?.weightBps ?? Math.min(freeBps, 5_000)) / 100))
  const [limit, setLimit] = useState(agent ? plain(agent.dailyLimit) : '1')
  const [merchants, setMerchants] = useState((agent?.merchants ?? [suggestedMerchant]).join('\n'))
  const [problem, setProblem] = useState('')
  const [more, setMore] = useState(false)
  const most = ((agent?.weightBps ?? 0) + freeBps) / 100

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const weightBps = /^\d+(\.\d{1,2})?$/.test(share.trim()) ? Math.round(Number(share) * 100) : 0
    const dailyLimit = parseAmount(limit)
    const allowed = [...new Set(merchants.split(/[\s,]+/).filter(Boolean))]
    const given = address.trim()
    if (weightBps < 100 || weightBps > most * 100) return setProblem(`The share must be between 1% and ${most}%.`)
    if (!dailyLimit) return setProblem('Enter a daily limit above zero, such as 0.50.')
    // What is wrong from here on is under "More options".
    setMore(true)
    if (given && !StrKey.isValidEd25519PublicKey(given)) return setProblem('The agent’s address must start with G.')
    if (!allowed.every((shop) => StrKey.isValidEd25519PublicKey(shop) || StrKey.isValidContract(shop))) {
      return setProblem('A merchant address must start with G or C.')
    }
    if (allowed.includes(given)) return setProblem('An agent cannot be its own merchant: it could pay itself.')
    onSave({ address: given || undefined, name: name.trim(), rules: { weightBps, dailyLimit, merchants: allowed, active: agent?.active ?? true } })
  }

  const shops = (
    <label className="block font-semibold">
      Merchants it can pay
      <textarea
        id="agent-merchants"
        rows={2}
        className="mt-1 block w-full rounded-xl border-[1.5px] border-[#b9c8b8] p-3 text-base font-medium break-all"
        value={merchants}
        onChange={(e) => setMerchants(e.target.value)}
      />
      <span className="mt-1 block text-sm font-normal text-soft">One address per line. Up to 10.</span>
    </label>
  )

  return (
    <Dialog title={agent ? 'Edit agent' : invited ? `${invited.name || 'Your agent'} asks for a budget` : 'Add your own agent'} onClose={onClose}>
      <form onSubmit={submit} className="mt-4 grid gap-4">
        <Field id="agent-name" label="Name" hint="Only saved in this browser." value={name} maxLength={MAX_NAME} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Field id="agent-share" label="Share of yield, %" inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} />
          <Field id="agent-limit" label="Daily limit, USDC" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
        </div>
        {agent ? shops : (
          <details open={more} onToggle={(event) => setMore(event.currentTarget.open)}>
            <summary className="cursor-pointer font-semibold">More options</summary>
            <div className="mt-3 grid gap-4">
              <Field
                id="agent-address"
                label="Agent’s Stellar address"
                hint={invited ? undefined : 'Leave it empty, and we make one.'}
                placeholder="G…"
                value={address}
                readOnly={!!invited}
                onChange={(e) => setAddress(e.target.value)}
              />
              {shops}
            </div>
          </details>
        )}
        {problem && <p role="alert" className="font-semibold text-stop">{problem}</p>}
        <div className="grid grid-cols-2 gap-2.5">
          <Button look="main" type="submit">{agent ? 'Save' : 'Add agent'}</Button>
          <Button onClick={onBack ?? onClose}>{onBack ? 'Back' : 'Cancel'}</Button>
        </div>
        {onShowCode && (
          <p className="text-[15px] text-soft">
            Runs in your own code? <button type="button" className="font-semibold text-ink link" onClick={onShowCode}>Show the code</button>
          </p>
        )}
        {onRemove && (
          <Button look="stop" onClick={onRemove}>
            Remove this agent
          </Button>
        )}
      </form>
    </Dialog>
  )
}
