import { CopyLine } from './CopyLine.tsx'

/** All that an agent needs to be told to set itself up. With `hasKey` it was added before, and finds its key in the .env file. */
export function Sentence({ hasKey = false }: { hasKey?: boolean }) {
  const guide = `${location.origin}/skill.md`
  const rest = `and set up Nibble for me${hasKey ? ' with the key in .env' : ''}.`
  return (
    <>
      {!hasKey && <p className="font-semibold">Paste this into Claude Code or a similar agent</p>}
      <CopyLine text={`Read ${guide} ${rest}`}>
        {/* The address gives way first, so that the rest stays readable. */}
        <p className="flex gap-1 whitespace-nowrap">
          Read <span className="min-w-20 shrink-[999] truncate text-forest">{guide}</span> <span className="truncate sm:shrink-0">{rest}</span>
        </p>
      </CopyLine>
    </>
  )
}
