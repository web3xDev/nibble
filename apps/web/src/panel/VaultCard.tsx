import type { VaultState } from '@nibble/core'
import { useState } from 'react'
import { money, parseAmount, plain, short } from './format.ts'
import type { Funds } from './wallet.ts'
import { Button, Field } from './ui.tsx'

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
  onDeposit: (amount: bigint) => void
  onWithdraw: (amount: bigint) => void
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
  const [text, setText] = useState('1,000')
  const amount = parseAmount(text)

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
  const poor = !funds?.balance
  return (
    <>
      <Field id="amount" label="Amount in USDC" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
      <p className="flex flex-wrap justify-between gap-x-4 text-[15px] text-soft">
        <span>In your wallet: {money(funds?.balance ?? 0n)}</span>
        <button type="button" className="font-semibold text-ink link" onClick={() => setText(plain(state.principal))}>
          All my principal
        </button>
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        <Button look="main" disabled={!!busy || !amount} working={busy === 'deposit' && 'Depositing…'} onClick={() => on.onDeposit(amount!)}>Deposit</Button>
        <Button disabled={!!busy || !amount || state.principal === 0n} working={busy === 'withdraw' && 'Withdrawing…'} onClick={() => on.onWithdraw(amount!)}>Withdraw</Button>
      </div>
      {poor && (
        <Button disabled={!!busy || !funds} working={busy === 'tokens' && 'Getting test USDC…'} onClick={on.onGetTokens}>Get 50,000 test USDC</Button>
      )}
      {state.unallocated >= 100_000n && (
        <div className="mt-1 grid gap-2 border-t-[1.5px] border-[#d3dfcd] pt-3">
          <p className="text-[15px]">{money(state.unallocated)} USDC of yield belongs to no agent.</p>
          <Button disabled={!!busy} working={busy === 'claim' && 'Sending…'} onClick={on.onClaim}>Send it to my wallet</Button>
        </div>
      )}
      <p className="text-[15px] text-soft">Always use Deposit. Tokens sent straight to the vault address get stuck there.</p>
      <p className="text-[15px] text-soft">Signed in as {short(wallet)}</p>
    </>
  )
}
