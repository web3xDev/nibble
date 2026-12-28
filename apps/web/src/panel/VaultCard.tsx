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
  busy: boolean
  onConnect: () => void
  onGetTokens: () => void
  onOpenVault: () => void
  onShowMine: () => void
  onDeposit: (amount: bigint) => void
  onWithdraw: (amount: bigint) => void
  onClaim: () => void
}

export function VaultCard(props: Props) {
  return (
    <section id="vault" className="grid content-start gap-3 self-start rounded-3xl bg-meadow p-5 sm:p-6">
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
        <Button look="main" onClick={on.onConnect}>Connect wallet</Button>
      </>
    )
  }
  if (!owned && hasVault) {
    return (
      <>
        <p className="text-soft">You are watching the demo vault.</p>
        <Button look="main" onClick={on.onShowMine}>Go to my vault</Button>
      </>
    )
  }
  const poor = !funds?.balance
  if (!owned || !state) {
    return (
      <>
        <p className="text-soft">
          {poor ? 'First, get some worthless test tokens to try it with.' : `You have ${money(funds.balance!)} test USDC. Open a vault for it. Its yield is simulated, so you can watch it grow within minutes.`}
        </p>
        {poor ? (
          <Button look="main" disabled={busy || !funds} onClick={on.onGetTokens}>Get 50,000 test USDC</Button>
        ) : (
          <Button look="main" disabled={busy} onClick={on.onOpenVault}>Open my vault</Button>
        )}
      </>
    )
  }
  return (
    <>
      <Field id="amount" label="Amount in USDC" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
      <p className="flex flex-wrap justify-between gap-x-4 text-[15px] text-soft">
        <span>In your wallet: {money(funds?.balance ?? 0n)}</span>
        <button type="button" className="font-semibold text-ink underline" onClick={() => setText(plain(state.principal))}>
          All my principal
        </button>
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        <Button look="main" disabled={busy || !amount} onClick={() => on.onDeposit(amount!)}>Deposit</Button>
        <Button disabled={busy || !amount || state.principal === 0n} onClick={() => on.onWithdraw(amount!)}>Withdraw</Button>
      </div>
      {poor && (
        <Button disabled={busy || !funds} onClick={on.onGetTokens}>Get 50,000 test USDC</Button>
      )}
      {state.unallocated >= 100_000n && (
        <div className="mt-1 grid gap-2 border-t-[1.5px] border-[#d3dfcd] pt-3">
          <p className="text-[15px]">{money(state.unallocated)} USDC of yield belongs to no agent.</p>
          <Button disabled={busy} onClick={on.onClaim}>Send it to my wallet</Button>
        </div>
      )}
      <p className="text-[15px] text-soft">Always use Deposit. Tokens sent straight to the vault address get stuck there.</p>
      <p className="text-[15px] text-soft">Signed in as {short(wallet)}</p>
    </>
  )
}
