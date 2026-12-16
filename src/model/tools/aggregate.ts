import type { Agg } from "../../wire/tools.ts"
import type { ToolMetric } from "./types.ts"
import type { Call } from "../../wire/tools.ts"

/** The metrics a breakdown ranks by, in menu order. */
export const TOOL_METRICS: Array<ToolMetric> = ["calls", "time", "tokens"]

const percentile = (sorted: Array<number>, p: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0

/** The totals of a set of calls, all under one tool and group. */
export function aggregate(tool: string, group: string, calls: Array<Call>): Agg {
  const times = calls.map((c) => c.ms).sort((a, b) => a - b)
  const sum = (f: (c: Call) => number) => calls.reduce((n, c) => n + f(c), 0)
  return {
    tool,
    group,
    n: calls.length,
    ms: sum((c) => c.ms),
    tok: sum((c) => c.tok),
    cost: sum((c) => c.cost),
    p50: percentile(times, 0.5),
    p95: percentile(times, 0.95),
    max: times[times.length - 1] ?? 0,
    errors: calls.filter((c) => c.status !== "ok").length,
  }
}

export const metricValue = (a: Agg, m: ToolMetric) =>
  m === "calls" ? a.n : m === "time" ? a.ms : a.tok

/** The largest value under the metric in a list: the bar length that means "all of it". */
export const peakOf = (aggs: Array<Agg>, m: ToolMetric) =>
  aggs.reduce((n, a) => Math.max(n, metricValue(a, m)), 0)

/** Biggest first under the metric, then most calls, then by name. */
export const byMetric = (m: ToolMetric) => (a: Agg, b: Agg) =>
  metricValue(b, m) - metricValue(a, m) || b.n - a.n || a.group.localeCompare(b.group)

/** Splits a list by a key, keeping each key's calls in their order. */
export function split<T>(items: Array<T>, key: (item: T) => string): Map<string, Array<T>> {
  const out = new Map<string, Array<T>>()
  for (const item of items) {
    const list = out.get(key(item))
    if (list) {
      list.push(item)
    } else {
      out.set(key(item), [item])
    }
  }
  return out
}
