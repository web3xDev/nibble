/** For agents that pay. */
export { Agent, BudgetExhaustedError, PaymentRefusedError } from '@nibble/agent'
export type { AgentEvent, AgentOptions } from '@nibble/agent'
export { connectAgent } from './connect.ts'
export type { ConnectOptions } from './connect.ts'

/** For APIs that get paid. */
export { CHANNEL_HEADER, Merchant } from '@nibble/merchant'
export type { ChargeResult, MerchantEvent, MerchantOptions, PaymentTerms, RefusalCode } from '@nibble/merchant'

/** For owners of a vault. */
export { ContractError, Vault, VaultErrorCode, createVault, fromUnits, keypairSigner, testnet, toUnits } from '@nibble/core'
export type { AgentRecord, AgentRules, Network, Sent, Signer, VaultConfig, VaultState } from '@nibble/core'

/** Remembers payments after a restart. */
export { sqliteStore } from '@nibble/core/store'
export type { Store } from '@nibble/core/store'
