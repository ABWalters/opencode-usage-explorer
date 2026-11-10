import type { Agg } from "../../tool-types.ts"
import { compact, usd } from "../format.ts"
import { metricValue } from "./aggregate.ts"
import { type Call, isSub, type Metric } from "./types.ts"

/** Run time: 18ms, 4.3s, 2m 05s, 3h 12m. */
export function fmtMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  const s = ms / 1000
  if (s < 10) return `${s.toFixed(1)}s`
  if (s < 60) return `${Math.round(s)}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(Math.round(s % 60)).padStart(2, "0")}s`
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`
}

/** An estimate, so with a tilde: ~830, ~12K, ~2.1M. */
export const fmtEst = (n: number) => `~${compact(n)}`

export const fmtCount = (n: number) => n.toLocaleString("en-US")

/** A call count with its noun: `1 call`, `2 calls`. */
export const fmtCalls = (n: number) => `${fmtCount(n)} ${n === 1 ? "call" : "calls"}`

/** The count beside a ranked list's heading: none while the total is unknown or the load failed. */
export const callsHead = (total: number | undefined, error: string | undefined) =>
  total === undefined || error ? undefined : fmtCalls(total)

/** An aggregate's value under the metric; a subagent's tokens are exact, so no tilde. */
export function fmtValue(a: Agg, m: Metric): string {
  const v = metricValue(a, m)
  if (m === "calls") return fmtCount(v)
  if (m === "time") return fmtMs(v)
  return a.tool === "subagent" ? compact(v) : fmtEst(v)
}

/** A single call's tokens: exact for a subagent, otherwise an estimate. */
export const fmtCallTokens = (c: Call) => (isSub(c) ? compact(c.tok) : fmtEst(c.tok))

/** What a subagent call cost, e.g. `$0.42`. */
export const fmtCost = usd
