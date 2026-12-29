/** The word "agents" in the headline, with a white edge like a sticker. */
export function Agents() {
  return (
    <span className="relative isolate mx-[0.1em] inline-block whitespace-nowrap text-forest">
      {/* The edge: the same word behind, drawn with a thick line. */}
      <span className="absolute inset-0 -z-1 text-white [-webkit-text-stroke:0.22em_white] [stroke-linejoin:round]" aria-hidden="true">
        agents
      </span>
      agents
    </span>
  )
}
