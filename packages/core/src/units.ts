/** Stellar assets have 7 decimals. Amounts are bigint in the smallest unit. */
const DECIMALS = 7

export function toUnits(amount: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount)
  if (!match) throw new Error(`Invalid amount: "${amount}"`)
  return BigInt(match[1]! + (match[2] ?? '').padEnd(DECIMALS, '0'))
}

export function fromUnits(units: bigint): string {
  const sign = units < 0n ? '-' : ''
  const digits = (units < 0n ? -units : units).toString().padStart(DECIMALS + 1, '0')
  const fraction = digits.slice(-DECIMALS).replace(/0+$/, '')
  return sign + digits.slice(0, -DECIMALS) + (fraction && `.${fraction}`)
}
