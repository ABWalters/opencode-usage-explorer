import { groupTotals } from "./buckets.ts"
import type { GroupTotals } from "./buckets.ts"
import { agentOf, modelIndexOf } from "./group.ts"
import { both, focusKeep, shareOf } from "./model-view.ts"
import type { Focus } from "./model-view.ts"
import { rowTokens, rowValue } from "./rows.ts"
import { valueOf } from "./unit.ts"
import type { Metric } from "./unit.ts"
import type { Day } from "../wire/session.ts"
import type { Slice, Totals } from "../wire/totals.ts"

/**
 * The breakdown tables of the Model view and of a session's Breakdown tab: the same rules, fed
 * from the slices already loaded. Pure; nothing here reads more data.
 */

/** A session's Breakdown tab opens only when it used more than one model or more than one agent. */
export const breakdownShown = (t: Totals) => t.models.length > 1 || t.agents.length > 1

/** Keeps the rows of one session day; `null` keeps every row. */
export const onSessionDay = (day: number | null) => (r: Slice) => day === null || r.t === day

/**
 * A session day's figures for the header, from the session's day list, which is never bounded. Zero
 * for a day the session did not use.
 */
export function dayFigures(days: Array<Day>, day: number) {
  const d = days.find((x) => x.start === day)
  return { cost: d?.cost ?? 0, tokens: d?.tokens ?? 0 }
}

/**
 * Whether the slices hold any of a day's rows. The slice bounds drop whole old days, so a day
 * with usage in the day list but no rows here is not itemised.
 */
export const dayItemised = (rows: Array<Slice>, day: number) => rows.some(onSessionDay(day))

/** The day total's line that names the whole session: only for a day of a multi-day session. */
export const wholeLineShown = (day: number | null, dayCount: number) => day !== null && dayCount > 1

/** A table's total row: the sums of its rows in every figure the table shows. */
const ZERO: GroupTotals = { group: -1, tokens: 0, input: 0, output: 0, cache: 0, cost: 0 }
function sumTable(t: Array<GroupTotals>): GroupTotals {
  const s = { ...ZERO }
  for (const x of t) {
    s.tokens += x.tokens
    s.input += x.input
    s.output += x.output
    s.cache += x.cache
    s.cost += x.cost
  }
  return s
}

/** Tokens and cost of some rows, as the figures of a session's header. */
export function sumSlices(rows: Array<Slice>) {
  return rows.reduce((s, r) => ({ tokens: s.tokens + rowTokens(r), cost: s.cost + r.cost }), {
    tokens: 0,
    cost: 0,
  })
}

/** The sum of the rows in the metric's unit. */
export const totalOf = (rows: Array<Slice>, metric: Metric) =>
  rows.reduce((n, r) => n + rowValue(r, metric), 0)

/**
 * The model and agent tables. Each is filtered by the other table's focus and by `keep` (the
 * selected day, if any), and sorted by the metric, largest first. A table is never filtered by its
 * own focus.
 */
export function breakdownTables(
  rows: Array<Slice>,
  sizes: { models: number; agents: number },
  focus: Focus | null,
  metric: Metric,
  keep: (r: Slice) => boolean,
) {
  const table = (rs: Array<Slice>, count: number, key: (r: Slice) => number) =>
    groupTotals(rs, count, key).sort((a, b) => valueOf(b, metric) - valueOf(a, metric))
  const modelTable = table(
    rows.filter(both(focusKeep(focus, "agent"), keep)),
    sizes.models,
    modelIndexOf,
  )
  const agentTable = table(
    rows.filter(both(focusKeep(focus, "model"), keep)),
    sizes.agents,
    agentOf,
  )
  return {
    modelTable,
    agentTable,
    modelSum: sumTable(modelTable),
    agentSum: sumTable(agentTable),
  }
}

/** A row's share of its own table, in the metric's unit: the table's shares add to 100%. */
export const shareIn = (metric: Metric) => (t: GroupTotals, sum: GroupTotals) =>
  shareOf(valueOf(t, metric), valueOf(sum, metric))
