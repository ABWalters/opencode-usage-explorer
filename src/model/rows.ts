import type { Metric, Slice } from "../types.ts"

export const rowTokens = (r: Slice) => r.input + r.output + r.reasoning + r.cacheRead + r.cacheWrite
export const rowValue = (r: Slice, metric: Metric) => (metric === "cost" ? r.cost : rowTokens(r))

/** Rows inside the range, optionally for one model (index into `Dataset.models`). */
export function rowsIn<T extends Slice>(
  rows: T[],
  range: { start: number; end: number },
  model: number | null = null,
): T[] {
  return rows.filter(
    (r) => r.t >= range.start && r.t <= range.end && (model === null || r.m === model),
  )
}
