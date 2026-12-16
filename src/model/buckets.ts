import type { Metric } from "./unit.ts"
import type { Slice } from "../wire/totals.ts"
import type { Range } from "./range.ts"
import { rowsIn, rowTokens, rowValue } from "./rows.ts"

export type Bucket = {
  start: number
  end: number
  /** Axis label. */
  label: string
  /** Long form for the readout line. */
  title: string
}

export type BucketTotals = Bucket & {
  /** Metric value per model index. */
  perModel: Array<number>
  total: number
}

/** One entry per bar of the range: the metric summed per model. */
export function bucketTotals(
  rows: Array<Slice>,
  range: Range,
  metric: Metric,
  modelCount: number,
  model: number | null = null,
): Array<BucketTotals> {
  const out = range.buckets.map((b) => ({
    ...b,
    perModel: Array.from({ length: modelCount }, () => 0),
    total: 0,
  }))
  let cursor = 0
  // Rows inside the range always land in a bar: the last bar ends after `range.end`.
  for (const r of rowsIn(rows, range, model).sort((a, b) => a.t - b.t)) {
    while (cursor < out.length - 1 && r.t >= (out[cursor] as BucketTotals).end) {
      cursor++
    }
    const b = out[cursor] as BucketTotals
    const v = rowValue(r, metric)
    b.perModel[r.m] = (b.perModel[r.m] as number) + v
    b.total += v
  }
  return out
}

export type ModelTotals = {
  model: number
  tokens: number
  input: number
  output: number
  cache: number
  cost: number
}

/** Per-model totals for the rows. Output includes reasoning; cache is reads plus writes. Models with no activity are dropped. */
export function modelTotals(rows: Array<Slice>, modelCount: number): Array<ModelTotals> {
  const out: Array<ModelTotals> = Array.from({ length: modelCount }, (_, model) => ({
    model,
    tokens: 0,
    input: 0,
    output: 0,
    cache: 0,
    cost: 0,
  }))
  for (const r of rows) {
    const t = out[r.m] as ModelTotals
    t.input += r.input
    t.output += r.output + r.reasoning
    t.cache += r.cacheRead + r.cacheWrite
    t.tokens += rowTokens(r)
    t.cost += r.cost
  }
  return out.filter((t) => t.tokens > 0)
}
