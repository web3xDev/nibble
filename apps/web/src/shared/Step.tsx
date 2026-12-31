/** What to do, with its number in a circle. */
export function Step({ number, children }: { number: number; children: string }) {
  return (
    <p className="flex items-center gap-2.5 font-semibold">
      <span className="grid size-7 place-items-center rounded-full bg-forest text-sm text-white">{number}</span>
      {children}
    </p>
  )
}
