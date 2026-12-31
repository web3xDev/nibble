import { useEffect, useRef, useState } from 'react'
import { short } from './format.ts'
import { Button } from './ui.tsx'

/** The connected wallet's address, which opens what can be done with it. */
export function WalletMenu({ address, onDisconnect }: { address: string; onDisconnect: () => void }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return setCopied(false)
    const closeOutside = ({ target }: Event) => !menu.current?.contains(target as Node) && setOpen(false)
    const closeOnEscape = ({ key }: KeyboardEvent) => key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  const copy = async () => {
    await navigator.clipboard.writeText(address)
    setCopied(true)
  }
  const item = 'block min-h-11 w-full rounded-xl px-3.5 text-left font-semibold hover:bg-meadow'
  return (
    <div ref={menu} className="relative z-10">
      <Button aria-expanded={open} aria-label={`Your wallet, ${short(address)}`} onClick={() => setOpen(!open)}>
        <span className="flex items-center gap-2">
          {short(address)}
          <svg viewBox="0 0 12 12" className={`size-3 ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m2 4 4 4 4-4" />
          </svg>
        </span>
      </Button>
      {open && (
        <div className="absolute top-full right-0 mt-3 w-44 rounded-2xl bg-white p-1.5 shadow-lg">
          <button type="button" className={item} onClick={copy}>
            <span aria-live="polite">{copied ? 'Copied' : 'Copy address'}</span>
          </button>
          <button type="button" className={`${item} text-[#a5301a]`} onClick={onDisconnect}>Disconnect</button>
        </div>
      )}
    </div>
  )
}
