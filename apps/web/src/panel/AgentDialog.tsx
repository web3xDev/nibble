import type { AgentRecord, AgentRules } from '@nibble/core'
import { StrKey } from '@stellar/stellar-sdk'
import { useState, type FormEvent } from 'react'
import { explain } from './errors.ts'
import { parseAmount, plain } from './format.ts'
import { MAX_NAME, type Invitation } from './invitation.ts'
import { Button, CopyButton, Dialog, Field } from './ui.tsx'
import { createAgentAccount } from './wallet.ts'

export type AgentForm = { address: string; name: string; rules: AgentRules }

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
  onClose: () => void
}

const envLine = (secret: string) => `AGENT_SECRET=${secret}`

export function AgentDialog({ agent, name: oldName = '', invited, freeBps, suggestedMerchant = '', onSave, onRemove, onClose }: Props) {
  const [name, setName] = useState(invited?.name ?? oldName)
  const [address, setAddress] = useState(agent?.address ?? invited?.address ?? '')
  const [share, setShare] = useState(String((agent?.weightBps ?? Math.min(freeBps, 5_000)) / 100))
  const [limit, setLimit] = useState(agent ? plain(agent.dailyLimit) : '1')
  const [merchants, setMerchants] = useState((agent?.merchants ?? [suggestedMerchant]).join('\n'))
  const [problem, setProblem] = useState('')
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<{ address: string; secret: string }>()
  const [copied, setCopied] = useState(false)
  const most = ((agent?.weightBps ?? 0) + freeBps) / 100

  const create = async () => {
    setCreating(true)
    setProblem('')
    try {
      const account = await createAgentAccount()
      setCreated(account)
      setAddress(account.address)
    } catch (error) {
      setProblem(explain(error))
    }
    setCreating(false)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const weightBps = /^\d+(\.\d{1,2})?$/.test(share.trim()) ? Math.round(Number(share) * 100) : 0
    const dailyLimit = parseAmount(limit)
    const shops = [...new Set(merchants.split(/[\s,]+/).filter(Boolean))]
    if (!StrKey.isValidEd25519PublicKey(address.trim())) return setProblem('The agent’s address must start with G.')
    if (weightBps < 100 || weightBps > most * 100) return setProblem(`The share must be between 1% and ${most}%.`)
    if (!dailyLimit) return setProblem('Enter a daily limit above zero, such as 0.50.')
    if (!shops.every((shop) => StrKey.isValidEd25519PublicKey(shop) || StrKey.isValidContract(shop))) {
      return setProblem('A merchant address must start with G or C.')
    }
    if (shops.includes(address.trim())) return setProblem('An agent cannot be its own merchant: it could pay itself.')
    if (created?.address === address.trim() && !copied) return setProblem('Copy the secret key first. You cannot see it again.')
    onSave({ address: address.trim(), name: name.trim(), rules: { weightBps, dailyLimit, merchants: shops, active: agent?.active ?? true } })
  }

  return (
    <Dialog title={agent ? 'Edit agent' : invited ? `${invited.name || 'Your agent'} asks for a budget` : 'Add agent'} onClose={onClose}>
      <form onSubmit={submit} className="mt-4 grid gap-4">
        <Field id="agent-name" label="Name" hint="Only saved in this browser." value={name} maxLength={MAX_NAME} onChange={(e) => setName(e.target.value)} />
        {!agent && (
          <div>
            <Field
              id="agent-address"
              label="Agent’s Stellar address"
              placeholder="G…"
              value={address}
              readOnly={creating || !!created || !!invited}
              onChange={(e) => setAddress(e.target.value)}
            />
            {invited ? null : created ? (
              <div className="mt-2.5 grid gap-3 rounded-2xl bg-honey p-4">
                <p className="text-[15px]">
                  <b className="font-semibold">This is your agent’s secret key.</b> Put it in your agent’s .env file. You only see it once.
                </p>
                <code className="rounded-xl bg-white px-3 py-2 text-[13px] break-all">{envLine(created.secret)}</code>
                <CopyButton text={envLine(created.secret)} look="plain" label="Copy secret key" onCopied={() => setCopied(true)} />
              </div>
            ) : (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <span className="text-[15px] text-soft">No address yet?</span>
                <Button working={creating && 'Creating…'} onClick={create}>Create one for me</Button>
              </div>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field id="agent-share" label="Share of yield, %" inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} />
          <Field id="agent-limit" label="Daily limit, USDC" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
        </div>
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
        {problem && <p role="alert" className="font-semibold text-stop">{problem}</p>}
        <div className="grid grid-cols-2 gap-2.5">
          <Button look="main" type="submit">{agent ? 'Save' : 'Add agent'}</Button>
          <Button onClick={onClose}>Cancel</Button>
        </div>
        {onRemove && (
          <Button look="stop" onClick={onRemove}>
            Remove this agent
          </Button>
        )}
      </form>
    </Dialog>
  )
}
