import { CALLS_PAGE_MAX, type CallsPage, type CallsRequest } from "../../wire/tools.ts"
import { isSub, type ToolMetric } from "./types.ts"
import type { Call, SortKey } from "../../wire/tools.ts"

const KEY: Record<SortKey, (c: Call) => number> = {
  slowest: (c) => c.ms,
  largest: (c) => c.tok,
  newest: (c) => c.at,
}

export const SORTS: { id: SortKey; label: string }[] = [
  { id: "slowest", label: "Slowest" },
  { id: "largest", label: "Largest" },
  { id: "newest", label: "Newest" },
]

/** What a metric calls "worst": the latest calls, the slowest, the largest. */
export const WORST: Record<ToolMetric, { sort: SortKey; head: string }> = {
  calls: { sort: "newest", head: "Latest 3" },
  time: { sort: "slowest", head: "Slowest 3" },
  tokens: { sort: "largest", head: "Largest 3" },
}

type Filter = {
  /** Only this tool. Without one, subagents stay out. */
  tool?: string
  group?: string
}

/** The calls matching the filter, ranked by `sort`, ties newest first. */
export function rankCalls(calls: Call[], sort: SortKey, filter: Filter = {}): Call[] {
  const key = KEY[sort]
  return calls
    .filter((c) => (filter.tool ? c.tool === filter.tool : !isSub(c)))
    .filter((c) => !filter.group || c.group === filter.group)
    .sort((a, b) => key(b) - key(a) || b.at - a.at || b.id - a.id)
}

/** One window of the ranked calls: `total` matches, `calls` is the page from `offset`. */
export function pageOf(calls: Call[], req: CallsRequest): CallsPage {
  const ranked = rankCalls(calls, req.sort, { tool: req.tool, group: req.group })
  const start = Math.max(0, Math.floor(req.offset))
  const limit = Math.max(0, Math.min(Math.floor(req.limit), CALLS_PAGE_MAX))
  return { total: ranked.length, calls: ranked.slice(start, start + limit) }
}
