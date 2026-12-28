import { useState } from 'react'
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
      <div className="font-display text-[clamp(3.4rem,7vw,5.25rem)] leading-tight font-bold">{whole(requestsPerDay)}</div>
      <p>requests every day, at {PRICE} USDC each</p>
      <p className="mt-4 text-[15px] text-soft">
        That is {perYear.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC a year at an example rate of{' '}
        {RATE * 100}%, after the {NIBBLE_SHARE * 100}% of the yield that Nibble keeps. Real rates change.
      </p>
    </div>
  )
}
