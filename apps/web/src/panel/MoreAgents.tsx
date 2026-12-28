import { BACKDROP, Pet, type Kind } from '../shared/Pet.tsx'
import { Button } from './ui.tsx'

/** With more agents than this only the first row is shown, so that the payments and the vault stay close. */
const ALWAYS_SHOWN = 6
const FIRST_ROW = 3
const FACES = 5

export const shownAgents = (count: number, showAll: boolean) => (showAll || count <= ALWAYS_SHOWN ? count : FIRST_ROW)

type Props = {
  count: number
  /** The animals of the agents which are not shown. */
  hidden: Kind[]
  onToggle: () => void
}

/** The strip below the agent cards which shows the others, or puts them away again. */
export function MoreAgents({ count, hidden, onToggle }: Props) {
  if (count <= ALWAYS_SHOWN) return null
  return (
    <div className="mt-4 flex items-center gap-3 rounded-3xl border-[1.5px] border-line px-4 py-3 sm:px-5">
      {hidden.length > 0 && (
        <div className="flex shrink-0" aria-hidden="true">
          {hidden.slice(0, FACES).map((kind, i) => (
            <div key={i} className={`-ml-3 size-11 shrink-0 overflow-hidden rounded-full border-[2.5px] first:ml-0 border-white ${BACKDROP[kind]} ${i > 1 ? 'max-sm:hidden' : ''}`}>
              <Pet kind={kind} className="mx-auto mt-0.5 w-9" />
            </div>
          ))}
        </div>
      )}
      <span className="mr-auto font-semibold">{hidden.length > 0 ? `${hidden.length} more agents` : `All ${count} agents`}</span>
      <Button className="shrink-0" onClick={onToggle}>{hidden.length > 0 ? 'Show all' : 'Show fewer'}</Button>
    </div>
  )
}
