import { CALLS_PAGE_MAX } from "../../wire/tools.ts"
import type { CallsPage, CallsRequest } from "../../wire/tools.ts"
import { isSub } from "./types.ts"
import type { ToolMetric } from "./types.ts"
import type { Call, SortKey } from "../../wire/tools.ts"

const KEY: Record<SortKey, (c: Call) => number> = {
  slowest: (c) => c.ms,
  largest: (c) => c.tok,
  newest: (c) => c.at,
}

/** The ways a call list can be ranked, in menu order. */
export const SORT_KEYS: Array<SortKey> = ["slowest", "largest", "newest"]

/** What a metric calls "worst": the latest calls, the slowest, the largest. */
export const WORST: Record<ToolMetric, { sort: SortKey }> = {
  calls: { sort: "newest" },
  time: { sort: "slowest" },
  tokens: { sort: "largest" },
}
/** How many calls a "worst" list shows. */
export const WORST_COUNT = 3

type Filter = {
  /** Only this tool. Without one, subagents stay out. */
  tool?: string
  group?: string
  failedOnly?: boolean
}

/** The calls matching the filter, ranked by `sort`, ties newest first. */
export function rankCalls(calls: Array<Call>, sort: SortKey, filter: Filter = {}): Array<Call> {
  const key = KEY[sort]
  return calls
    .filter((c) => (filter.tool ? c.tool === filter.tool : !isSub(c)))
    .filter((c) => !filter.group || c.group === filter.group)
    .filter((c) => !filter.failedOnly || c.status !== "ok")
    .sort((a, b) => key(b) - key(a) || b.at - a.at || b.id - a.id)
}

/** One window of the ranked calls: `total` matches, `calls` is the page from `offset`. */
export function pageOf(calls: Array<Call>, req: CallsRequest): CallsPage {
  const ranked = rankCalls(calls, req.sort, {
    tool: req.tool,
    group: req.group,
    failedOnly: req.failedOnly,
  })
  const start = Math.max(0, Math.floor(req.offset))
  const limit = Math.max(0, Math.min(Math.floor(req.limit), CALLS_PAGE_MAX))
  return {
    total: ranked.length,
    ms: ranked.reduce((sum, call) => sum + call.ms, 0),
    tok: ranked.reduce((sum, call) => sum + call.tok, 0),
    calls: ranked.slice(start, start + limit),
  }
}
