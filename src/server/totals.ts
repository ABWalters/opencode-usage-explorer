import { rowTokens } from "../model/rows.ts"
import { modelOf } from "../model/model-key.ts"
import { zoneOf } from "../model/zone.ts"
import type { ModelInfo } from "../wire/shared.ts"
import type { Slice, Totals } from "../wire/totals.ts"
import type { QuarterRow } from "./db/readers/totals.ts"
import { HOUR, QUARTER } from "../shared/time.ts"
import { boundTotals } from "./totals-bounds.ts"
import { byCountThenName } from "../model/sort.ts"

/**
 * Usage for the Totals view, bucketed in the viewer's time zone: per model per hour or per model
 * per day. `groups` are per 15-minute quarter, so days and hours that start at :30 or :45 still
 * split correctly.
 */
export function foldTotals(
  groups: Array<QuarterRow>,
  tz: string | undefined,
  bar: "hour" | "day",
): Totals {
  const zone = zoneOf(tz)
  // Hours count from the local midnight, so a zone at :30 or :45 gets hours that start there.
  const hourStart = (at: number) => {
    const day = zone.dayStart(at)
    return day + Math.floor((at - day) / HOUR) * HOUR
  }
  const totals = new Map<string, number>()
  const folded = new Map<string, { key: string; t: number } & Omit<Slice, "m" | "t">>()
  for (const g of groups) {
    const key = g.model
    totals.set(key, (totals.get(key) ?? 0) + rowTokens(g))
    const at = g.q * QUARTER
    const t = bar === "hour" ? hourStart(at) : zone.dayStart(at)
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
  const order = [...totals].sort(
    byCountThenName(
      ([, count]) => count,
      ([key]) => key,
    ),
  )
  const index = new Map(order.map(([key], i) => [key, i]))
  const indexOf = (key: string) => {
    const m = index.get(key)
    if (m === undefined) {
      throw new Error(`Model ${key} has usage rows but no total`)
    }
    return m
  }
  const models: Array<ModelInfo> = order.map(([key]) => modelOf(key))
  const rows: Array<Slice> = [...folded.values()]
    .map(({ key, ...r }) => ({ m: indexOf(key), ...r }))
    .sort((a, b) => a.t - b.t || a.m - b.m)
  return boundTotals(models, rows)
}
