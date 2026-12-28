/** A market stall that sells data, 116 wide. */
export function Stall() {
  return (
    <>
      <path d="M4 62V150M112 62V150" stroke="#7a4a29" strokeWidth="7" />
      <rect x="4" y="56" width="108" height="50" fill="#5c361c" />
      <rect x="30" y="68" width="56" height="36" rx="5" fill="#fff" />
      <text x="58" y="93" textAnchor="middle" fontSize="24" fill="#17301f" className="font-display font-bold">{'{ }'}</text>
      <rect x="-4" y="104" width="124" height="52" rx="5" fill="#a8683a" />
      <rect x="-9" y="99" width="134" height="12" rx="6" fill="#7a4a29" />
      {[0, 1, 2, 3, 4].map((stripe) => (
        <path key={stripe} d={`M${stripe * 26 - 7} 30H${stripe * 26 + 19}V49A13 13 0 0 1 ${stripe * 26 - 7} 49Z`} fill={stripe % 2 ? '#fff' : '#d9523a'} />
      ))}
      <rect x="24" y="4" width="68" height="32" rx="9" fill="#fff" stroke="#5c361c" strokeWidth="3.5" />
      <text x="58" y="28" textAnchor="middle" fontSize="23" fill="#17301f" className="font-display font-bold">API</text>
    </>
  )
}
