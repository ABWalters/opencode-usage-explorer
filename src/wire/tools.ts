import * as z from "zod/mini"
import { list, num, str } from "./shared.ts"

export const ToolStatus = z.enum(["ok", "error", "timeout"])

/** What a set of calls adds up to: all calls of a tool, or of one group inside it. */
export const Agg = z.object({
  tool: str,
  group: str,
  n: num,
  /** Total run time; for subagents, summed wall time. */
  ms: num,
  /** Estimated result tokens; for subagents, exact tokens. */
  tok: num,
  cost: num,
  p50: num,
  p95: num,
  max: num,
  errors: num,
})

export const GROUPS_MAX = 90
/** Tools one breakdown lists. */
export const BREAKDOWN_TOOLS_MAX = 100

/** A tool's totals and its groups (the biggest by calls, time and tokens; the rest only count). */
export const ToolAgg = z.object({
  ...Agg.shape,
  groups: list(Agg, GROUPS_MAX),
  groupTotal: num,
})

/** Set when enough shell calls are file reads or searches the read, grep and glob tools do. */
export const ShellHint = z.object({ n: num, of: num, names: list(str, 4) })

export const ToolCallsRequest = z.object({ id: str })

/** The Tool calls tab's first screen: numbers only, no individual calls. */
export const ToolBreakdown = z.object({
  /** The root session the calls belong to. */
  id: str,
  calls: num,
  /** Exact totals for ordinary tool calls across the tree, before displayed tool bounds. */
  ordinary: Agg,
  /** Number of ordinary tools before the displayed tool bound. */
  toolTotal: num,
  tools: list(ToolAgg, BREAKDOWN_TOOLS_MAX),
  hint: z.nullable(ShellHint),
})

export const SortKey = z.enum(["slowest", "largest", "newest"])

/** One tool call, grouped, with estimated result tokens, secrets masked and the label cut. */
export const Call = z.object({
  /** Position in the session's call list (oldest first): stable while the session is unchanged. */
  id: num,
  tool: str,
  /** `git status`, `.ts`, `explore`; the tool's own name when it has no groups. */
  group: str,
  /** The command, path, pattern or task. Possibly multi-line. */
  label: str,
  /** Created at, ms. */
  at: num,
  /** Run time in ms. For a subagent call it is the wall time of its whole child session. */
  ms: num,
  /** Estimated result tokens; for a subagent call, the child session's exact tokens. */
  tok: num,
  /** A subagent's exact cost in USD; 0 otherwise. */
  cost: num,
  status: ToolStatus,
  exit: z.optional(num),
  /** The agent type that made the call (build, explore…). */
  agent: str,
})

export const CALLS_PAGE_MAX = 50

export const CallsRequest = z.object({
  id: str,
  /** Only this tool. Without one, subagent calls stay out. */
  tool: z.optional(str),
  group: z.optional(str),
  /** Only calls that failed or timed out. */
  failedOnly: z.optional(z.boolean()),
  sort: SortKey,
  offset: num,
  /** At most `CALLS_PAGE_MAX`. */
  limit: num,
})

/** One page of the ranked calls: `total` is how many match, `calls` the window from `offset`. */
export const CallsPage = z.object({
  total: num,
  /** Matching total run time, across all pages. */
  ms: num,
  /** Matching estimated result tokens, across all pages. */
  tok: num,
  calls: list(Call, CALLS_PAGE_MAX),
})

// Payload types, derived from the schemas above.
export type ToolStatus = z.infer<typeof ToolStatus>
export type Agg = z.infer<typeof Agg>
export type ToolAgg = z.infer<typeof ToolAgg>
export type ShellHint = z.infer<typeof ShellHint>
export type ToolCallsRequest = z.infer<typeof ToolCallsRequest>
export type ToolBreakdown = z.infer<typeof ToolBreakdown>
export type SortKey = z.infer<typeof SortKey>
export type Call = z.infer<typeof Call>
export type CallsRequest = z.infer<typeof CallsRequest>
export type CallsPage = z.infer<typeof CallsPage>
