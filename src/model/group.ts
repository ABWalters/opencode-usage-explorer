import type { Slice } from "../wire/totals.ts"
import type { BucketTotals } from "./buckets.ts"
import type { Day } from "../wire/session.ts"

/** What the figures are grouped by. */
export type GroupBy = "model" | "session"

/** The control's choices, in order. Model is where the panel opens. */
export const GROUPS: Array<GroupBy> = ["model", "session"]
export const DEFAULT_GROUP: GroupBy = "model"

/** A row's agent or model index: what Group by Agent and Group by Model stack and total by. */
export const agentOf = (r: Slice) => r.a
export const modelOf = (r: Slice) => r.m

/**
 * Bars for Group by Session: the selected session's part of each bar against the rest. `days` are
 * the session's own days; a bar takes the days that start inside it. An hourly bar cannot be told
 * apart from the session's day, so it takes the day's share of the whole range instead.
 */
export function sessionBars(
  bars: Array<BucketTotals>,
  days: Array<{ start: number; value: number }>,
  rangeShare: number,
  hourly: boolean,
): Array<BucketTotals> {
  return bars.map((b) => {
    const mine = hourly
      ? b.total * rangeShare
      : days.filter((d) => d.start >= b.start && d.start < b.end).reduce((n, d) => n + d.value, 0)
    const picked = Math.min(b.total, mine)
    return { ...b, parts: [picked, b.total - picked] }
  })
}

/** A session's days in the metric, for `sessionBars`. */
export const dayValues = (days: Array<Day>, metric: "tokens" | "cost") =>
  days.map((d) => ({ start: d.start, value: d[metric] }))
