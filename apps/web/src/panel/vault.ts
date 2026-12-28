import { Vault, type AgentRecord, type VaultState } from '@nibble/core'
import { useCallback, useEffect, useState } from 'react'

const POLL_MS = 5_000

export type Snapshot = {
  address: string
  state: VaultState
  agents: AgentRecord[]
  paused: boolean
  owner: string
  strategy: string
  /** Nibble's share of the yield, in basis points. */
  feeBps: number
}

async function load(address: string): Promise<Snapshot> {
  const vault = new Vault(address)
  const [state, agents, paused, owner, { strategy, feeBps }] = await Promise.all([
    vault.state(),
    vault.agents(),
    vault.paused(),
    vault.owner(),
    vault.config(),
  ])
  return { address, state, agents, paused, owner, strategy, feeBps }
}

/** Follows a vault. When the network fails, the last known numbers stay and `stale` is set. */
export function useVault(address: string | undefined) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [stale, setStale] = useState(false)

  const refresh = useCallback(async () => {
    if (!address) return
    try {
      setSnapshot(await load(address))
      setStale(false)
    } catch {
      setStale(true)
    }
  }, [address])

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      if (!document.hidden) await refresh()
      if (!stopped) timer = setTimeout(poll, POLL_MS)
    }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [refresh])

  // Never show one vault's numbers under another vault's name.
  return { snapshot: snapshot?.address === address ? snapshot : null, stale, refresh }
}
