/** Checks what agents type before anything is done with it. */
import { toUnits } from '@nibble/core/units'
import { StrKey } from '@stellar/stellar-sdk'
import { z } from 'zod'

export const setupInput = {
  vault: z
    .string()
    .refine(StrKey.isValidContract, 'The vault must be a Stellar contract, which starts with C')
    .optional()
    .describe('Address of the vault that pays for you. Only needed when several vaults added you.'),
  maxPrice: z
    .string()
    .refine((value) => /^\d+(\.\d{1,7})?$/.test(value) && toUnits(value) > 0n, 'The highest price must be above zero, such as 0.01')
    .optional()
    .describe('Most to pay for one request, in USDC. 0.01 unless set. Ask your owner before you raise it.'),
}

export const fetchInput = {
  url: z.url({ protocol: /^https?$/, error: 'The URL must start with https://' }),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional(),
}
