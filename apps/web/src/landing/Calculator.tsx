import { useState, type ReactNode } from 'react'
import { Acorn } from '../shared/Pet.tsx'
import { NIBBLE_SHARE, PRICE, RATE, budget } from './budget.ts'

const DEPOSITS = [50, 100, 500, 1_000, 5_000, 10_000, 50_000]

const whole = (amount: number) => amount.toLocaleString('en-US')

export function Calculator() {
  const [step, setStep] = useState(3)
  const deposit = DEPOSITS[step]!
  const { perYear, requestsPerDay } = budget(deposit)
  return (
    <div className="rounded-[1.75rem] bg-white p-6 sm:p-9">
      <label htmlFor="deposit" className="flex flex-wrap justify-between gap-x-3 font-semibold">
        Your deposit <span>{whole(deposit)} USDC</span>
      </label>
      <input
        id="deposit"
        type="range"
        min="0"
        max={DEPOSITS.length - 1}
        value={step}
        aria-valuetext={`${whole(deposit)} USDC`}
        onChange={(event) => setStep(Number(event.target.value))}
        className="mt-1 mb-4 h-11 w-full cursor-pointer accent-leaf"
      />
      {/* The numbers are sized by the card, so that the largest ones fit on every screen. */}
      <div className="@container">
        <dl className="grid grid-cols-[1.25fr_1fr] border-t-[1.5px] border-line pt-4">
          <Result label="Yield a year">
            <svg viewBox="-13 -16 26 37" className="mr-[0.2em] inline-block h-[1em] align-[-0.12em]" aria-hidden="true">
              <Acorn />
            </svg>
            {perYear.toLocaleString('en-US', { maximumFractionDigits: 1 })} <small className="text-[0.5em]">USDC</small>
          </Result>
          <Result label="Requests a day" className="border-l-[1.5px] border-line pl-[5cqw]">{whole(requestsPerDay)}</Result>
        </dl>
      </div>
      <p className="mt-4 text-sm text-soft">
        Example: {RATE * 100}% a year and {PRICE} USDC a request, after Nibble’s {NIBBLE_SHARE * 100}% share of the yield. Real rates change.
      </p>
    </div>
  )
}

function Result({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <dt className="text-[15px]">{label}</dt>
      <dd className="font-display text-[min(8.5cqw,2.9rem)] leading-tight font-bold whitespace-nowrap">{children}</dd>
    </div>
  )
}
