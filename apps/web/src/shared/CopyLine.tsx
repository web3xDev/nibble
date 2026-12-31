import type { ReactNode } from 'react'
import { CopyButton } from '../panel/ui.tsx'

/** One line to copy. What does not fit is cut off on screen, but copied. */
export function CopyLine({ text, children, onCopied }: { text: string; children: ReactNode; onCopied?: () => void }) {
  return (
    <div className="mt-2.5 flex items-center gap-3 rounded-2xl border-2 border-line bg-white p-2.5 pl-4">
      <div className="min-w-0 flex-1" title={text}>{children}</div>
      <CopyButton text={text} label="Copy" onCopied={onCopied} />
    </div>
  )
}
