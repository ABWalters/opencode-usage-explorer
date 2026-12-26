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
  /** Metric value per group index (agent or model). */
  parts: Array<number>
  total: number
}

/** One entry per bar of the range: the metric summed per group, `key` giving a row's group. */
export function bucketTotals(
  rows: Array<Slice>,
  range: Range,
  metric: Metric,
  groupCount: number,
  key: (r: Slice) => number,
  keep?: (r: Slice) => boolean,
): Array<BucketTotals> {
  const out = range.buckets.map((b) => ({
    ...b,
    parts: Array.from({ length: groupCount }, () => 0),
    total: 0,
  }))
  const first = out[0]
  const last = out.at(-1)
  if (!first || !last) {
    return out
  }
  let cursor = 0
  // The server stamps partial first buckets at their actual local calendar boundary. Rows up to
  // `range.end` land in a bar: the last bar ends after it.
  const displayedRows = rowsIn(rows, { start: first.start, end: range.end }, keep)
  for (const r of displayedRows.sort((a, b) => a.t - b.t)) {
    while (cursor < out.length - 1 && r.t >= (out[cursor] as BucketTotals).end) {
      cursor++
    }
    const b = out[cursor] as BucketTotals
    const v = rowValue(r, metric)
    b.parts[key(r)] = (b.parts[key(r)] ?? 0) + v
    b.total += v
  }
  return out
}

export type GroupTotals = {
  group: number
  tokens: number
  input: number
  output: number
  cache: number
  cost: number
}

/** Per-group totals for the rows. Output includes reasoning; cache is reads plus writes. Groups with no activity are dropped. */
export function groupTotals(
  rows: Array<Slice>,
  groupCount: number,
  key: (r: Slice) => number,
): Array<GroupTotals> {
  const out: Array<GroupTotals> = Array.from({ length: groupCount }, (_, group) => ({
    group,
    tokens: 0,
    input: 0,
    output: 0,
    cache: 0,
    cost: 0,
  }))
  for (const r of rows) {
    const t = out[key(r)]
    if (!t) {
      continue
    }
    t.input += r.input
    t.output += r.output + r.reasoning
    t.cache += r.cacheRead + r.cacheWrite
    t.tokens += rowTokens(r)
    t.cost += r.cost
  }
  return out.filter((t) => t.tokens > 0 || t.cost > 0)
}
