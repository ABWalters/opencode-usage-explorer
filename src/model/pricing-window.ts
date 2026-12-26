import type { Range } from "./range.ts"
import type { Slice } from "../wire/totals.ts"

/** Intersect pricing with the portion of a period whose whole buckets survived the response cap. */
export function retainedPricingWindow(
  range: Range,
  rows: Array<Slice>,
  selectedDay: number | null,
): { from: number; to: number } | undefined {
  if (rows.length === 0) {
    return undefined
  }
  const firstRow = rows[0]
  const lastRow = rows.at(-1)
  if (!firstRow || !lastRow) {
    return undefined
  }
  const first = range.buckets.find((bucket) => bucket.start === firstRow.t)
  const last = range.buckets.find((bucket) => bucket.start === lastRow.t)
  if (!first || !last) {
    return undefined
  }
  let from = Math.max(range.start, first.start)
  let to = Math.min(range.end, last.end - 1)
  if (selectedDay !== null) {
    const bucket = range.buckets.find((item) => item.start === selectedDay)
    if (!bucket) {
      return undefined
    }
    from = Math.max(from, bucket.start)
    to = Math.min(to, bucket.end - 1)
  }
  return from <= to ? { from, to } : undefined
}
