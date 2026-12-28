import type { AgentRecord } from '@nibble/core'
import { money, nearLimit, requests, short, usedPercent } from './format.ts'
import { BACKDROP, Pet, type Kind } from '../shared/Pet.tsx'
import { Button } from './ui.tsx'

type Props = {
  agent: AgentRecord
  name: string
  kind: Kind
  /** What one request costs, to show the budget as a number of requests. */
  price: string
  merchantName: (address: string) => string
  paused: boolean
  /** Only the owner gets buttons. */
  controls: { busy: boolean; onStop: () => void; onStart: () => void; onEdit: () => void; onCollect: () => void } | null
}

export function AgentCard({ agent, name, kind, price, merchantName, paused, controls }: Props) {
  const resting = paused || !agent.active
  const spent = agent.dailyRemaining === 0n
  const status = resting ? 'Stopped' : spent ? 'Done for today' : 'Active'
  return (
    <article className="grid grid-cols-[6rem_minmax(0,1fr)] overflow-hidden rounded-3xl border-[1.5px] border-line sm:grid-cols-[8rem_minmax(0,1fr)] lg:flex lg:flex-col">
      <div className={`relative min-h-36 overflow-hidden lg:h-36 ${BACKDROP[kind]} ${resting ? 'opacity-65 grayscale' : ''}`}>
        <Pet kind={kind} className="absolute -bottom-1.5 left-1/2 h-24 -translate-x-1/2 sm:h-32 lg:h-36" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3.5 p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="text-xl break-words">{name}</h3>
          <span className={`flex items-center gap-1.5 text-sm font-semibold ${resting || spent ? 'text-soft' : 'text-[#1d6b3a]'}`}>
            <span className="size-2 rounded-full bg-current" />
            {status}
          </span>
        </div>
        <div>
          <div className="font-display text-4xl leading-tight font-semibold">{requests(agent.credit, price)}</div>
          <div className="text-[15px] text-soft">requests left, worth {money(agent.credit)} USDC</div>
        </div>
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span>Daily limit</span>
            <span className="text-[15px] text-soft">
              {money(agent.dailyLimit - agent.dailyRemaining)} of {money(agent.dailyLimit)} USDC
            </span>
          </div>
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-line">
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${nearLimit(agent) ? 'bg-amber' : 'bg-leaf'}`}
              style={{ width: `${usedPercent(agent)}%` }}
            />
          </div>
        </div>
        <p className="text-[15px] text-soft">Can only pay {agent.merchants.map(merchantName).join(', ') || 'nobody yet'}</p>
        {controls && (
          <div className="mt-auto grid gap-2">
            {!agent.active && agent.openChannels > 0 && (
              <Button disabled={controls.busy} onClick={controls.onCollect}>
                Collect leftovers
              </Button>
            )}
            <div className="grid grid-cols-[1fr_auto] gap-2">
              {agent.active ? (
                <Button look="stop" disabled={controls.busy} onClick={controls.onStop}>
                  Stop {name === short(agent.address) ? 'agent' : name}
                </Button>
              ) : (
                <Button disabled={controls.busy} onClick={controls.onStart}>
                  Start again
                </Button>
              )}
              <Button disabled={controls.busy} onClick={controls.onEdit} aria-label={`Edit ${name}`}>
                Edit
              </Button>
            </div>
          </div>
        )}
      </div>
    </article>
  )
}
