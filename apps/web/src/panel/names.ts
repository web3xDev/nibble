/** Contracts only know addresses. Names of your own agents stay in this browser. */
const key = (agent: string) => `nibble.name.${agent}`

export function saveName(agent: string, name: string): void {
  if (name) localStorage.setItem(key(agent), name)
  else localStorage.removeItem(key(agent))
}

export function savedName(agent: string): string | null {
  return localStorage.getItem(key(agent))
}
