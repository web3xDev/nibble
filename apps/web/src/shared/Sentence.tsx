import { CopyLine } from './CopyLine.tsx'

/** All that an agent needs to be told to set itself up. */
export function Sentence() {
  const guide = `${location.origin}/skill.md`
  return (
    <>
      <p className="font-semibold">Paste this into Claude Code or a similar agent</p>
      <CopyLine text={`Read ${guide} and set up Nibble for me.`}>
        {/* The address gives way first, so that the rest stays readable. */}
        <p className="flex gap-1 whitespace-nowrap">
          Read <span className="min-w-20 shrink-[999] truncate text-forest">{guide}</span> <span className="truncate sm:shrink-0">and set up Nibble for me.</span>
        </p>
      </CopyLine>
    </>
  )
}
