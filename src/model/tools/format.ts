import type { Agg } from "../../wire/tools.ts"
import { fmtMs } from "../duration.ts"
import { compact } from "../format.ts"
import { metricValue } from "./aggregate.ts"
import { isSub, type ToolMetric } from "./types.ts"
import type { Call } from "../../wire/tools.ts"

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
  if (m === "calls") return fmtCount(v)
  if (m === "time") return fmtMs(v)
  return isSub(a) ? compact(v) : fmtEst(v)
}

/** A single call's tokens: exact for a subagent, otherwise an estimate. */
export const fmtCallTokens = (c: Call) => (isSub(c) ? compact(c.tok) : fmtEst(c.tok))
