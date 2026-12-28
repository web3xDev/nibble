import { ContractError } from '@nibble/core'

const REASONS: Record<number, string> = {
  1: 'Enter an amount above zero.',
  3: 'This agent is no longer in the vault.',
  4: 'This agent is already in the vault.',
  6: 'This agent still has money set aside with a merchant. Stop it and collect the leftovers first.',
  13: 'The money set aside is already on its way back.',
  14: 'The merchant still has time to collect. Try again in a few minutes.',
  15: 'The agents’ shares add up to more than 100%.',
  16: 'That is more agents or merchants than a vault allows.',
  18: 'That is more than your principal.',
}

/** Turns an error into something a person can act on. */
export function explain(error: unknown): string {
  if (error instanceof ContractError) {
    if (error.code !== undefined && REASONS[error.code]) return REASONS[error.code]!
    if (/balance is not sufficient|resulting balance/i.test(error.message)) return 'Your wallet does not hold that much.'
    if (/failed on the ledger/.test(error.message)) return 'Stellar could not complete it. Nothing was changed. Try again.'
    return 'The contract refused this. Nothing was changed.'
  }
  const message = error instanceof Error ? error.message : (error as { message?: unknown } | null)?.message
  if (typeof message !== 'string' || !message) return 'Something went wrong. Nothing was sent.'
  if (/reject|declin|denied|cancel/i.test(message)) return 'You declined it in your wallet. Nothing was sent.'
  if (/failed to fetch|network ?error|timeout/i.test(message)) return 'Stellar testnet did not answer. Try again.'
  return message
}
