import type { AgentRecord } from '@nibble/core'
import { fineMoney, money, nearLimit, requests, usedPercent, type Status } from './format.ts'
import { BACKDROP, Pet, type Kind } from '../shared/Pet.tsx'
import { Blank, Button } from './ui.tsx'

type Props = {
  /** Null while it loads. */
  agent: AgentRecord | null
  name: string | undefined
  kind: Kind
  /** What one request costs, to show the budget as a number of requests. */
  price: string
  merchantName: (address: string) => string
  status: Status
  /** Keeps its picture at the side on large screens too, to fill the row on its own. */
  wide?: boolean
  /** Only the owner gets buttons. */
  controls: { busy: boolean; allStopped: boolean; doing?: string; onStop: () => void; onStart: () => void; onEdit: () => void; onConnect: () => void; onCollect: () => void } | null
}

export function AgentCard({ agent, name, kind, price, merchantName, status, wide, controls }: Props) {
  return (
    <article className={`grid grid-cols-[6rem_minmax(0,1fr)] overflow-hidden rounded-3xl border-[1.5px] border-line sm:grid-cols-[8rem_minmax(0,1fr)] ${wide ? 'lg:grid-cols-[15rem_minmax(0,1fr)]' : 'lg:flex lg:flex-col'}`}>
      <div className={`relative min-h-36 overflow-hidden ${wide ? '' : 'lg:h-36'} ${status === 'stopped' ? 'bg-[#e6dfd6]' : BACKDROP[kind]}`}>
        <Pet kind={kind} asleep={status !== 'awake'} className={`absolute -bottom-1.5 left-1/2 h-24 -translate-x-1/2 sm:h-32 ${wide ? 'lg:h-44' : 'lg:h-36'}`} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3.5 p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="text-xl break-words">{name ?? <Blank>Researcher</Blank>}</h3>
          {status !== 'awake' && (
            <span className="text-sm font-semibold text-soft">{status === 'stopped' ? 'Stopped' : 'Done for today'}</span>
          )}
        </div>
        <div>
          <div className="font-display text-4xl leading-tight font-semibold">{agent ? requests(agent.credit, price) : <Blank>50,000</Blank>}</div>
          <div className="text-[15px] text-soft">requests left ({agent ? fineMoney(agent.credit) : <Blank>50.00</Blank>} USDC)</div>
        </div>
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span>Daily limit</span>
            <span className="text-[15px] text-soft">
              {agent ? `${money(agent.dailyLimit - agent.dailyRemaining)} of ${money(agent.dailyLimit)} USDC` : <Blank>1.00 of 20.00 USDC</Blank>}
            </span>
          </div>
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-line">
            {agent && (
              <div
                className={`h-full rounded-full transition-[width] duration-500 ${nearLimit(agent) ? 'bg-amber' : 'bg-leaf'}`}
                style={{ width: `${usedPercent(agent)}%` }}
              />
            )}
          </div>
        </div>
        <p className="text-[15px] text-soft">Only pays: {agent ? agent.merchants.map(merchantName).join(', ') || 'nobody yet' : <Blank>Crypto price API (demo)</Blank>}</p>
        {agent && controls && (
          <div className="mt-auto grid gap-2">
            {!agent.active && agent.openChannels > 0 && (
              <Button disabled={controls.busy} working={controls.doing === 'collect' && 'Collecting…'} onClick={controls.onCollect}>
                Collect leftovers
              </Button>
            )}
            <div className="flex flex-wrap gap-2 *:flex-auto *:px-2.5!">
              {/* While all agents are stopped, they start together from the banner. */}
              {controls.allStopped ? null : agent.active ? (
                <Button look="stop" disabled={controls.busy} working={controls.doing === 'stop' && 'Stopping…'} onClick={controls.onStop} aria-label={`Stop ${name}`}>
                  Stop
                </Button>
              ) : (
                <Button disabled={controls.busy} working={controls.doing === 'start' && 'Starting…'} onClick={controls.onStart} aria-label={`Start ${name}`}>
                  Start
                </Button>
              )}
              <Button disabled={controls.busy} working={(controls.doing === 'edit' && 'Saving…') || (controls.doing === 'remove' && 'Removing…')} onClick={controls.onEdit} aria-label={`Edit ${name}`}>
                Edit
              </Button>
              <Button onClick={controls.onConnect} aria-label={`Connect ${name}`}>Connect</Button>
            </div>
          </div>
        )}
      </div>
    </article>
  )
}
