/** Preserve the JavaScript number's round-trip decimal while keeping ordinary USD readable. */
export function formatRecordedUsd(value: number): string {
  const amount = String(value)
  if (/[eE]/.test(amount)) {
    return `$${amount}`
  }
  const point = amount.indexOf(".")
  const whole = point < 0 ? amount : amount.slice(0, point)
  const fraction = point < 0 ? undefined : amount.slice(point + 1)
  const dollars = Number(whole).toLocaleString("en-US", { maximumFractionDigits: 0 })
  const cents = fraction === undefined ? "00" : fraction.length === 1 ? `${fraction}0` : fraction
  return `$${dollars}.${cents}`
}

/**
 * A recorded cost as text. A request that used tokens but recorded no cost has an unknown cost, so
 * a group holding one shows a dash, not $0.00.
 */
export function formatRecordedOrDash(cost: number, unpriced: number): string {
  return unpriced > 0 && cost === 0 ? "–" : formatRecordedUsd(cost)
}
