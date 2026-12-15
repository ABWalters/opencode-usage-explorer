import { zoneOf } from "../model/zone.ts"
import type { ModelInfo, Slice, Totals } from "../types.ts"
import { LOOKBACK_MS, QUARTER } from "./db/usage-sql.ts"
import type { Rollup } from "./rollup/index.ts"
import { boundTotals } from "./totals-bounds.ts"

const HOUR = 3_600_000

type UsageGroup = {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
}
const tokensOf = (
  r: Pick<UsageGroup, "input" | "output" | "reasoning" | "cacheRead" | "cacheWrite">,
) => r.input + r.output + r.reasoning + r.cacheRead + r.cacheWrite

/**
 * Usage for the Totals view, bucketed in the viewer's time zone: per model per hour for yesterday and
 * today, per model per day before that. Read per 15-minute quarter from the rollup, so days that
 * start at :30 or :45 still split correctly. `complete` is false while older days are still indexing.
 * `viewerNow` (default: the rollup's clock) is the viewer's clock, which sets the bucket boundaries;
 * the rollup's own clock decides what is stored.
 */
export function readTotals(rollup: Rollup, tz?: string, viewerNow = rollup.now): Totals {
  const now = viewerNow
  const zone = zoneOf(tz)
  const complete = rollup.sync(now - LOOKBACK_MS)
  const groups = rollup.quarterModels(now - LOOKBACK_MS, now)

  const hourlyFrom = zone.dayStart(zone.dayStart(now) - 1)
  const totals = new Map<string, number>()
  const folded = new Map<string, { key: string; t: number } & Omit<Slice, "m" | "t">>()
  for (const g of groups) {
    const key = g.model
    totals.set(key, (totals.get(key) ?? 0) + tokensOf(g))
    const at = g.q * QUARTER
    const t = at >= hourlyFrom ? Math.floor(at / HOUR) * HOUR : zone.dayStart(at)
    const slot = `${t}|${key}`
    const row = folded.get(slot) ?? {
      key,
      t,
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
    }
    row.input += g.input
    row.output += g.output
    row.reasoning += g.reasoning
    row.cacheRead += g.cacheRead
    row.cacheWrite += g.cacheWrite
    row.cost += g.cost
    folded.set(slot, row)
  }
  // Largest model first, so colours stay put as the range changes.
  const order = [...totals.keys()].sort(
    (a, b) => (totals.get(b) as number) - (totals.get(a) as number) || a.localeCompare(b),
  )
  const index = new Map(order.map((key, i) => [key, i]))
  const models: ModelInfo[] = order.map((key) => {
    const at = key.indexOf("/")
    return { key, provider: key.slice(0, at), id: key.slice(at + 1) }
  })
  const rows: Slice[] = [...folded.values()]
    .map(({ key, ...r }) => ({ m: index.get(key) as number, ...r }))
    .sort((a, b) => a.t - b.t || a.m - b.m)
  return { now, ...boundTotals(models, rows), complete }
}
