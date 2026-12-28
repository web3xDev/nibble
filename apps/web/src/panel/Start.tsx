import type { ReactNode } from 'react'
import { money } from './format.ts'
import type { Funds } from './wallet.ts'
import { Button } from './ui.tsx'

type OpenVaultProps = { funds: Funds | null; busy?: string; onGetTokens: () => void; onOpenVault: () => void }

/** Takes the place of the numbers while the connected wallet has no vault. */
export function OpenVault({ funds, busy, onGetTokens, onOpenVault }: OpenVaultProps) {
  return (
    <>
      <h1 className="font-display text-[clamp(2.8rem,6vw,4rem)] leading-none font-bold">Open your vault</h1>
      <p className="mt-3 text-lg">Deposit once, and your agents spend only the yield.</p>
      <div className="mt-6 grid min-h-36 max-w-[23rem] content-between gap-4 rounded-2xl bg-white p-5">
        {funds?.balance ? (
          <>
            <p>You have {money(funds.balance)} test USDC. Its yield is simulated, so it grows within minutes.</p>
            <Button look="main" disabled={!!busy} working={busy === 'open' && 'Opening your vault…'} onClick={onOpenVault}>Open my vault</Button>
          </>
        ) : (
          <>
            <p>First, get some test USDC. It is free and has no real value.</p>
            <Button look="main" disabled={!!busy || !funds} working={busy === 'tokens' && 'Getting test USDC…'} onClick={onGetTokens}>Get 50,000 test USDC</Button>
          </>
        )}
      </div>
    </>
  )
}

const STEPS = [
  ['Get test USDC', 'Free test money to try it with.'],
  ['Open your vault', 'It belongs to your wallet. Only you can withdraw from it.'],
  ['Deposit', 'Your USDC starts to earn yield right away.'],
  ['Add an agent', 'Give it a share of the yield and a daily limit.'],
] as const

/** The way to a first agent. `current` counts from zero, and `children` is the button for that step. */
export function Steps({ current, children }: { current: number; children?: ReactNode }) {
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {STEPS.map(([title, text], i) => (
        <li
          key={title}
          aria-current={i === current ? 'step' : undefined}
          className="flex gap-3.5 rounded-3xl border-[1.5px] border-line p-5 aria-[current=step]:border-transparent aria-[current=step]:bg-honey"
        >
          <span
            className={`grid size-9 shrink-0 place-items-center rounded-full font-display text-lg font-bold ${i < current ? 'bg-forest text-white' : 'bg-meadow'} ${i === current ? 'bg-white!' : ''}`}
          >
            {i < current ? <Check /> : i + 1}
          </span>
          <div>
            <h3 className="text-xl">{title}</h3>
            <p className="mt-0.5 text-[15px] text-soft">{text}</p>
            {i === current && children && <div className="mt-3">{children}</div>}
          </div>
        </li>
      ))}
    </ol>
  )
}

const Check = () => (
  <svg viewBox="0 0 20 20" className="size-5" role="img" aria-label="Done">
    <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
