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
 * a group whose cost is all unknown shows a dash, not $0.00. A group with some unknown cost shows
 * its known part marked partial: it is a lower bound.
 */
export function formatRecordedOrDash(cost: number, unpriced: number): string {
  if (unpriced === 0) {
    return formatRecordedUsd(cost)
  }
  return cost === 0 ? "–" : `${formatRecordedUsd(cost)} ${PARTIAL}`
}

/** The cost of `count` compactions: a dash when they recorded no cost at all. */
export function compactionCostText(cost: number, count: number): string {
  return cost === 0 && count > 0 ? "–" : formatRecordedUsd(cost)
}

/** The marker on a figure that leaves out some requests. */
export const PARTIAL = "(partial)"

/** The note printed when a table has a partial figure. */
export const PARTIAL_NOTE = `${PARTIAL}: some requests have no price, so that figure is a lower bound. A dash means no request could be priced.`
