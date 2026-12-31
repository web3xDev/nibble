import { CopyButton } from '../panel/ui.tsx'

/** All that an agent needs to be told to set itself up. */
export function Sentence({ className = '' }: { className?: string }) {
  const guide = `${location.origin}/skill.md`
  return (
    <>
      <p className="text-[15px] text-soft">Paste this into Claude Code or a similar agent</p>
      <p className={`mt-2 mb-4 rounded-2xl border-2 border-line bg-white p-4 leading-snug font-semibold ${className}`}>
        Read <span className="break-words text-forest">{guide}</span> and set up Nibble for me.
      </p>
      <CopyButton text={`Read ${guide} and set up Nibble for me.`} label="Copy" />
    </>
  )
}
