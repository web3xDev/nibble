/** Code with its comments and keywords in colour. */
export function Snippet({ code, className = '' }: { code: string; className?: string }) {
  return (
    <pre tabIndex={0} className={`overflow-x-auto bg-cream leading-relaxed text-ink ${className}`}>
      {code.split(/(^ *\/\/.*|\b(?:import|from|const|await|new|return)\b)/m).map((part, i) => (
        <span key={i} className={part.trimStart().startsWith('//') ? 'text-soft' : i % 2 ? 'text-[#a34a12]' : ''}>
          {part}
        </span>
      ))}
    </pre>
  )
}
