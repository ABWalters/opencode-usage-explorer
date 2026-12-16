import type { ModelInfo } from "../wire/shared.ts"
import type { Slice } from "../wire/totals.ts"
import { MODELS_MAX } from "../wire/shared.ts"
import { SLICES_MAX } from "../wire/totals.ts"
import { OTHER_MODEL } from "../model/model-key.ts"

type Bounded = { models: Array<ModelInfo>; rows: Array<Slice> }

/**
 * Brings Totals inside the contract's limits. `models` is largest first and `rows` sorted by time
 * then model. Past `MODELS_MAX`, the smallest models are folded into one "other" entry (last in
 * the list, so the big ones keep their colours). Past `SLICES_MAX`, the oldest buckets are dropped,
 * whole, so no bucket is left half there.
 */
export function boundTotals(models: Array<ModelInfo>, rows: Array<Slice>): Bounded {
  const folded = models.length > MODELS_MAX ? foldSmallest(models, rows) : { models, rows }
  return { models: folded.models, rows: dropOldest(folded.rows) }
}

const FIELDS = ["input", "output", "reasoning", "cacheRead", "cacheWrite", "cost"] as const

function foldSmallest(models: Array<ModelInfo>, rows: Array<Slice>): Bounded {
  const other = MODELS_MAX - 1
  const sums = new Map<number, Slice>()
  const kept: Array<Slice> = []
  for (const r of rows) {
    if (r.m < other) {
      kept.push(r)
      continue
    }
    const sum = sums.get(r.t) ?? {
      m: other,
      t: r.t,
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
    }
    for (const f of FIELDS) {
      sum[f] += r[f]
    }
    sums.set(r.t, sum)
  }
  return {
    models: [...models.slice(0, other), OTHER_MODEL],
    rows: [...kept, ...sums.values()].sort((a, b) => a.t - b.t || a.m - b.m),
  }
}

function dropOldest(rows: Array<Slice>): Array<Slice> {
  if (rows.length <= SLICES_MAX) {
    return rows
  }
  let start = rows.length - SLICES_MAX
  while (start < rows.length && rows[start]?.t === rows[start - 1]?.t) {
    start++
  }
  return rows.slice(start)
}
