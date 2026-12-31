import type { ReactNode } from 'react'
import { explorer } from './deployment.ts'
import { Spinner } from './ui.tsx'

/** What we wait for: our own preparation, the owner's signature, or the ledger. */
export type Phase = 'preparing' | 'wallet' | 'sending'

export type Notice =
  /** `id` names the button that shows it too. */
  | { kind: 'busy'; id: string; task: string; phase: Phase }
  | { kind: 'done'; text: string; hash?: string }
  | { kind: 'failed'; title: string; reason: string }

const PHASES: Record<Phase, string> = {
  preparing: 'Getting it ready',
  wallet: 'Confirm in your wallet',
  sending: 'Sending to Stellar',
}

/** A card in the corner for each step of an action, from the click to the ledger. */
export function Progress({ notice, onClose }: { notice: Notice | null; onClose: () => void }) {
  return (
    // Always on the page, so that screen readers notice when its text changes.
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-5 z-10 sm:right-5 sm:left-auto sm:w-88">
      {notice && (
        // A new key for each step, so that it rises as a card of its own.
        <div key={notice.kind === 'busy' ? notice.phase : notice.kind} className="pointer-events-auto flex animate-rise items-center gap-3.5 rounded-[1.15rem] border-2 border-sand bg-white px-4 py-3.5 shadow-[0_4px_0_var(--color-sand)]">
          {notice.kind !== 'busy' ? <Mark good={notice.kind === 'done'} /> : notice.phase === 'wallet' ? <WalletMark /> : <Spinner className="size-8.5 text-forest" />}
          <div className="min-w-0 flex-1">
            {notice.kind === 'busy' ? (
              <>
                <Title>{PHASES[notice.phase]}</Title>
                <Detail>{notice.phase === 'sending' ? 'This takes about 5 seconds.' : notice.task}</Detail>
              </>
            ) : notice.kind === 'done' ? (
              <>
                <Title>{notice.text}</Title>
                {notice.hash && (
                  <a className="text-[15px] font-semibold link" href={explorer('tx', notice.hash)} target="_blank" rel="noreferrer">See transaction</a>
                )}
              </>
            ) : (
              <>
                <Title>{notice.title}</Title>
                <Detail>{notice.reason}</Detail>
              </>
            )}
          </div>
          {notice.kind !== 'busy' && (
            <button type="button" aria-label="Close" onClick={onClose} className="-mr-2 grid size-11 shrink-0 place-items-center self-start rounded-full text-soft hover:bg-meadow">
              <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

const Title = ({ children }: { children: ReactNode }) => <p className="text-[17px] leading-snug font-semibold">{children}</p>
const Detail = ({ children }: { children: ReactNode }) => <p className="text-[15px] leading-snug text-soft">{children}</p>

/** The one step that waits for the owner, so it does not spin like the others. */
function WalletMark() {
  return (
    <span className="grid size-8.5 shrink-0 place-items-center rounded-full bg-honey text-bark">
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14.5 6V4.2a1.2 1.2 0 0 0-1.5-1.1L4.2 5.2A1.6 1.6 0 0 0 3 6.8v8.4A1.8 1.8 0 0 0 4.8 17h10.4a1.8 1.8 0 0 0 1.8-1.8V7.8A1.8 1.8 0 0 0 15.2 6H4" />
        <path d="M13.4 11.5h.01" strokeWidth="3" />
      </svg>
    </span>
  )
}

function Mark({ good }: { good: boolean }) {
  return (
    <span className={`grid size-8.5 shrink-0 place-items-center rounded-full text-white ${good ? 'bg-forest' : 'bg-stop'}`}>
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
        <path d={good ? 'M4 10.5l4 4 8-9' : 'M5 5l10 10M15 5L5 15'} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}
