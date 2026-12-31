import { CopyLine } from './CopyLine.tsx'

/** All that an agent needs to be told to set itself up. */
export function Sentence() {
  const guide = `${location.origin}/skill.md`
  return (
    <CopyLine text={`Read ${guide} and set up Nibble for me.`}>
      <p className="text-balance">
        Read <span className="inline-block max-w-30 truncate align-bottom text-forest">{guide}</span> and set up Nibble for me.
      </p>
    </CopyLine>
  )
}
