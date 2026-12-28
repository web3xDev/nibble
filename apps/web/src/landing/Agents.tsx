import { Pet, type Kind } from '../shared/Pet.tsx'

const PLACES: [Kind, string][] = [
  ['rabbit', 'left-[-0.02em] -top-[0.62em] -rotate-8'],
  ['hedgehog', 'left-[0.98em] -top-[0.84em] [--blink-delay:1.3s]'],
  ['squirrel', 'left-[1.98em] -top-[0.6em] rotate-8 [--blink-delay:2.9s]'],
]

/** The word "agents" in the headline, with the animals looking over it. */
export function Agents() {
  return (
    <span className="relative isolate mx-[0.1em] inline-block whitespace-nowrap text-forest">
      {PLACES.map(([kind, place]) => (
        <span key={kind} className={`absolute -z-1 w-[1.15em] ${place}`}>
          <Pet kind={kind} blinking className="block w-full" />
        </span>
      ))}
      {/* The white edge: the same word behind, drawn with a thick line. */}
      <span className="absolute inset-0 -z-1 text-white [-webkit-text-stroke:0.22em_white] [stroke-linejoin:round]" aria-hidden="true">
        agents
      </span>
      agents
    </span>
  )
}
