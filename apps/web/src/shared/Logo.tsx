import { Acorn } from './Pet.tsx'

/** The name with its acorn. Both follow the text size. */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-[0.28em] font-display font-bold">
      <svg viewBox="-13 -16 26 37" className="h-[1.05em] -rotate-12" aria-hidden="true">
        <Acorn />
      </svg>
      Nibble
    </span>
  )
}
