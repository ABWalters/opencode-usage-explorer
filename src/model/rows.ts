import type { Metric } from "./unit.ts"
import type { Slice } from "../wire/totals.ts"

/** The five token counts every usage row carries. */
type TokenFields = Pick<Slice, "input" | "output" | "reasoning" | "cacheRead" | "cacheWrite">

/** All five token counts added up. */
export const rowTokens = (r: TokenFields) =>
  r.input + r.output + r.reasoning + r.cacheRead + r.cacheWrite
export const rowValue = (r: Slice, metric: Metric) => (metric === "cost" ? r.cost : rowTokens(r))

/** Rows inside the range, optionally for one model (index into `Dataset.models`). */
export function rowsIn<T extends Slice>(
  rows: Array<T>,
  range: { start: number; end: number },
  model: number | null = null,
): Array<T> {
  return rows.filter(
    (r) => r.t >= range.start && r.t <= range.end && (model === null || r.m === model),
  )
}
