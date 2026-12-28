import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'

const LOOKS = {
  plain: 'border-line bg-white hover:not-disabled:border-ink',
  main: 'border-forest bg-forest text-white hover:not-disabled:bg-deep',
  gold: 'border-gold bg-gold text-[#2b1c00] hover:not-disabled:brightness-105',
  stop: 'border-line bg-white text-stop hover:not-disabled:border-stop',
  danger: 'border-stop bg-stop text-white hover:not-disabled:brightness-110',
}

export function Button({ look = 'plain', className = '', ...props }: ComponentProps<'button'> & { look?: keyof typeof LOOKS }) {
  return (
    <button
      type="button"
      className={`min-h-11 rounded-xl border-[1.5px] px-4 font-semibold transition disabled:opacity-50 ${LOOKS[look]} ${className}`}
      {...props}
    />
  )
}

export function Field({ label, hint, ...props }: ComponentProps<'input'> & { label: string; hint?: string }) {
  return (
    <label className="block font-semibold">
      {label}
      <input
        className="mt-1 block min-h-11 w-full rounded-xl border-[1.5px] border-[#b9c8b8] bg-white px-3.5 text-lg font-medium"
        autoComplete="off"
        {...props}
      />
      {hint && <span className="mt-1 block text-sm font-normal text-soft">{hint}</span>}
    </label>
  )
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl p-6 text-ink backdrop:bg-deep/70"
    >
      <h2 className="text-2xl">{title}</h2>
      {children}
    </dialog>
  )
}

/** Glides from the last known amount to the new one, instead of jumping at every update. */
export function useGlide(target: bigint, ms: number): bigint {
  const [shown, setShown] = useState(target)
  const latest = useRef(target)
  latest.current = shown
  useEffect(() => {
    const from = latest.current
    const start = Date.now()
    if (from === target) return
    const timer = setInterval(() => {
      const part = Math.min(1, (Date.now() - start) / ms)
      setShown(from + ((target - from) * BigInt(Math.round(part * 1000))) / 1000n)
      if (part === 1) clearInterval(timer)
    }, 100)
    return () => clearInterval(timer)
  }, [target, ms])
  return shown
}
