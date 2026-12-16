import type { Agg, Call, SortKey } from "../../wire/tools.ts"
import { fmtMs } from "../../model/duration.ts"
import { compact } from "../../model/format.ts"
import { metricValue, TOOL_METRICS } from "../../model/tools/aggregate.ts"
import { SORT_KEYS, WORST_COUNT } from "../../model/tools/rank.ts"
import { isSub } from "../../model/tools/types.ts"
import type { ToolMetric } from "../../model/tools/types.ts"

/** An estimate, so with a tilde: ~830, ~12K, ~2.1M. */
const fmtEst = (n: number) => `~${compact(n)}`

export const fmtCount = (n: number) => n.toLocaleString("en-US")

/** A call count with its noun: `1 call`, `2 calls`. */
export const fmtCalls = (n: number) => `${fmtCount(n)} ${n === 1 ? "call" : "calls"}`

/** The count beside a ranked list's heading: none while the total is unknown or the load failed. */
export const callsHead = (total: number | undefined, error: string | undefined) =>
  total === undefined || error ? undefined : fmtCalls(total)

/** An aggregate's value under the metric; a subagent's tokens are exact, so no tilde. */
export function fmtValue(a: Agg, m: ToolMetric): string {
  const v = metricValue(a, m)
  if (m === "calls") {
    return fmtCount(v)
  }
  if (m === "time") {
    return fmtMs(v)
  }
  return isSub(a) ? compact(v) : fmtEst(v)
}

/** A single call's tokens: exact for a subagent, otherwise an estimate. */
export const fmtCallTokens = (c: Call) => (isSub(c) ? compact(c.tok) : fmtEst(c.tok))

/** The metric toggle's labels. */
const METRIC_LABEL: Record<ToolMetric, string> = {
  calls: "Calls",
  time: "Time",
  tokens: "Est. tokens",
}
export const METRIC_ITEMS = TOOL_METRICS.map((id) => ({ id, label: METRIC_LABEL[id] }))

/** The ranking's sort labels. */
const SORT_LABEL: Record<SortKey, string> = {
  slowest: "Slowest",
  largest: "Largest",
  newest: "Newest",
}
export const SORT_ITEMS = SORT_KEYS.map((id) => ({ id, label: SORT_LABEL[id] }))

/** The first word of each "worst" list heading, before the count. */
const WORST_WORD: Record<ToolMetric, string> = {
  calls: "Latest",
  time: "Slowest",
  tokens: "Largest",
}

/** The heading over a metric's worst calls: "Latest 3", "Slowest 3", "Largest 3". */
export const worstHead = (m: ToolMetric) => `${WORST_WORD[m]} ${WORST_COUNT}`
