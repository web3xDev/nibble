import type { VaultState } from '@nibble/core'
import { useState } from 'react'
import { money, parseAmount, plain } from './format.ts'
import type { Funds } from './wallet.ts'
import { Button, Tab } from './ui.tsx'

type Props = {
  /** The connected wallet, if any. */
  wallet: string | null
  /** The vault on screen belongs to the wallet. */
  owned: boolean
  /** The wallet has a vault of its own. */
  hasVault: boolean
  /** Null while it loads. */
  state: VaultState | null
  funds: Funds | null
  /** The action that is running, if any. */
  busy?: string
  onConnect: () => void
  onGetTokens: () => void
  onShowMine: () => void
  /** Resolves to whether it worked. */
  onDeposit: (amount: bigint) => Promise<boolean>
  /** Resolves to whether it worked. */
  onWithdraw: (amount: bigint) => Promise<boolean>
  onClaim: () => void
}

export function VaultCard({ className = '', ...props }: Props & { className?: string }) {
  return (
    <section id="vault" className={`grid content-start gap-3 self-start rounded-3xl bg-meadow p-5 sm:p-6 ${className}`}>
      <h2 className="text-[26px]">Your vault</h2>
      <Body {...props} />
    </section>
  )
}

function Body({ wallet, owned, hasVault, state, funds, busy, ...on }: Props) {
  if (!wallet) {
    return (
      <>
        <p className="text-soft">Connect a wallet on Stellar testnet to open your own vault.</p>
        <Button look="main" working={busy === 'connect' && 'Connecting…'} onClick={on.onConnect}>Connect wallet</Button>
      </>
    )
  }
  if (!owned || !state) {
    return (
      <>
        <p className="text-soft">You are watching the demo vault.</p>
        <Button look="main" onClick={on.onShowMine}>{hasVault ? 'Go to my vault' : 'Open your own'}</Button>
      </>
    )
  }
  return (
    <>
      <Transfer state={state} funds={funds} busy={busy} {...on} />
      {state.unallocated >= 100_000n && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t-[1.5px] border-[#d3dfcd] pt-4">
          <p className="text-[15px]">
            Unallocated yield
            <b className="block font-semibold">{money(state.unallocated)} USDC</b>
          </p>
          <Button disabled={!!busy} working={busy === 'claim' && 'Sending…'} onClick={on.onClaim}>Send to wallet</Button>
        </div>
      )}
    </>
  )
}

type TransferProps = Pick<Props, 'funds' | 'busy' | 'onGetTokens' | 'onDeposit' | 'onWithdraw'> & { state: VaultState }

/** Moves money between the wallet and the vault, one direction at a time. */
function Transfer({ state, funds, busy, onGetTokens, onDeposit, onWithdraw }: TransferProps) {
  const [direction, setDirection] = useState<'deposit' | 'withdraw'>('deposit')
  const [text, setText] = useState('1,000')
  const amount = parseAmount(text)
  const isDeposit = direction === 'deposit'
  const place = isDeposit ? 'wallet' : 'vault'
  /** Null while the wallet's balance loads. */
  const available = isDeposit ? (funds?.balance ?? null) : state.principal
  const isTooMuch = !busy && !!amount && !!available && amount > available

  const turn = (to: typeof direction) => {
    if (to === direction) return
    setDirection(to)
    setText('')
  }
  const move = async () => {
    const moved = await (isDeposit ? onDeposit : onWithdraw)(amount!)
    if (moved) setText('')
  }

  return (
    <>
      <div role="group" aria-label="Deposit or withdraw" className="grid grid-cols-2 rounded-[0.9rem] bg-[#dbe6d6] p-1 font-semibold">
        <Tab active={isDeposit} className="justify-center" onClick={() => turn('deposit')}>Deposit</Tab>
        <Tab active={!isDeposit} className="justify-center" onClick={() => turn('withdraw')}>Withdraw</Tab>
      </div>
      <div className="rounded-2xl border-[1.5px] border-[#b9c8b8] bg-white px-4 py-3 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-gold">
        <div className="flex items-baseline gap-3">
          <input
            id="amount"
            aria-label="Amount in USDC"
            aria-describedby="available"
            aria-invalid={isTooMuch}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            className="w-full min-w-0 bg-transparent font-display text-4xl font-semibold outline-none placeholder:text-[#93a394]"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <span className="font-semibold" aria-hidden="true">USDC</span>
        </div>
        <p className="mt-1 flex flex-wrap justify-between gap-x-4 text-[15px] text-soft">
          <span id="available" role="status" className={isTooMuch ? 'text-stop' : ''}>
            {isTooMuch ? 'Only ' : `In your ${place}: `}
            {available === null ? '…' : money(available)}
            {isTooMuch && ` in your ${place}`}
          </span>
          <button type="button" className="font-semibold text-ink link disabled:opacity-50" disabled={!available} onClick={() => setText(plain(available!))}>
            Max
          </button>
        </p>
      </div>
      {isDeposit && available === 0n ? (
        <Button look="main" disabled={!!busy} working={busy === 'tokens' && 'Getting test USDC…'} onClick={onGetTokens}>Get 50,000 test USDC</Button>
      ) : (
        <Button
          look="main"
          disabled={!!busy || !amount || !available || isTooMuch}
          working={busy === direction && (isDeposit ? 'Depositing…' : 'Withdrawing…')}
          onClick={move}
        >
          {isDeposit ? 'Deposit' : 'Withdraw'}
        </Button>
      )}
    </>
  )
}
