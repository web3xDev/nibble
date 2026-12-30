import { StrKey } from '@stellar/stellar-sdk'

/** Longest name that fits on an agent's card. */
export const MAX_NAME = 24

export type Invitation = { address: string; name: string }

/** Reads who asks to be added from a link such as `/app/?agent=G...&name=Claude`. */
export function readInvitation(search: string): Invitation | null {
  const query = new URLSearchParams(search)
  const address = query.get('agent') ?? ''
  if (!StrKey.isValidEd25519PublicKey(address)) return null
  return { address, name: (query.get('name') ?? '').trim().slice(0, MAX_NAME) }
}

export const invitedAgent = () => readInvitation(location.search)

/** The agent is in the vault, so a reload should not ask again. */
export const forgetInvitation = () => history.replaceState(null, '', location.pathname)
