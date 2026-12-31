import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'

/** Green for the one main action of a section or window, white for the others, and pink for stopping something. */
const LOOKS = {
  plain: '[--face:#fff] [--edge:#ccd8ca] text-ink',
  main: '[--face:var(--color-forest)] [--edge:#14592f] text-white',
  stop: '[--face:#ffe1d8] [--edge:#efb3a0] text-[#a5301a]',
  danger: '[--face:var(--color-stop)] [--edge:#85260f] text-white',
}

type ButtonProps = ComponentProps<'button'> & {
  look?: keyof typeof LOOKS
  /** What the button is doing right now, such as "Depositing…". */
  working?: string | false
}

export function Button({ look = 'plain', className = '', working, disabled, children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={`puffy min-h-11 rounded-[0.9rem] px-4 font-semibold [--depth:3px] [--line:2px] ${working ? 'cursor-progress' : 'disabled:opacity-50'} ${LOOKS[look]} ${className}`}
      disabled={disabled || !!working}
      {...props}
    >
      {working ? (
        <span className="flex items-center justify-center gap-2">
          <Spinner className="size-4.5" />
          {working}
        </span>
      ) : (
        children
      )}
    </button>
  )
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 animate-spin ${className}`} fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" opacity="0.2" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </svg>
  )
}

/** Stands in for a value that is still loading, and takes the space of the sample text it is given. */
export function Blank({ children, className = 'bg-line/70' }: { children: ReactNode; className?: string }) {
  return (
    <span aria-hidden="true" className={`animate-pulse rounded-lg text-transparent select-none ${className}`}>
      {children}
    </span>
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

export function Tab({ active, className = '', onClick, children }: { active: boolean; className?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={`flex min-h-10 items-center gap-1.5 rounded-[0.7rem] px-4 hover:bg-white/50 aria-pressed:bg-white ${className}`}>
      {children}
    </button>
  )
}

export function Dialog({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      className={`m-auto w-[calc(100%-2rem)] rounded-3xl p-6 text-ink backdrop:bg-black/45 ${wide ? 'max-w-2xl' : 'max-w-md'}`}
    >
      <h2 className="text-2xl">{title}</h2>
      {children}
    </dialog>
  )
}

/** A button that copies `text` and says so. */
export function CopyButton({ text, label, look = 'main', onCopied }: { text: string; label: string; look?: ButtonProps['look']; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    onCopied?.()
    setCopied(true)
    setTimeout(() => setCopied(false), 2_000)
  }
  return (
    <Button look={look} onClick={copy}>
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </Button>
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
