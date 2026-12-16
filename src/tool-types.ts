/** Tool-call payloads: derived from `wire/tools.ts`, plus the raw rows the server reads. */

import type * as z from "zod/mini"
import type * as tools from "./wire/tools.ts"

export { CALLS_PAGE_MAX, BREAKDOWN_TOOLS_MAX, GROUPS_MAX } from "./wire/tools.ts"

export type ToolCallStatus = z.infer<typeof tools.ToolStatus>
export type Agg = z.infer<typeof tools.Agg>
export type ToolAgg = z.infer<typeof tools.ToolAgg>
export type ShellHint = z.infer<typeof tools.ShellHint>
export type ToolCallsRequest = z.infer<typeof tools.ToolCallsRequest>
export type ToolBreakdown = z.infer<typeof tools.ToolBreakdown>
export type SortKey = z.infer<typeof tools.SortKey>
export type Call = z.infer<typeof tools.Call>
export type CallsRequest = z.infer<typeof tools.CallsRequest>
export type CallsPage = z.infer<typeof tools.CallsPage>

/** One tool call as read from the database. Lean on purpose: numbers, and text cut and masked. */
export type ToolCallRow = {
  /** Index into `ToolCallsData.units`: the session that made the call. */
  u: number
  tool: string
  /** What the call acted on, from its input: a command, path, pattern, URL, query or task. */
  label: string
  /** The agent type a subagent call dispatched (explore, general…); only on `subagent` calls. */
  sub?: string
  /** When the call was created, ms. */
  at: number
  /** Run time in ms (completed minus ran); 0 when it never finished. */
  ms: number
  /** Characters of the result text; the estimate of tokens comes from them. */
  chars: number
  status: ToolCallStatus
  /** The shell exit code, when it is not 0. */
  exit?: number
  /** For a subagent call: the child session's id, whose usage is exact. */
  child?: string
}

/** The raw calls of a session tree; server side only. */
export type ToolCallsData = {
  /** The root session the calls belong to. */
  id: string
  /** Session ids of the tree, referenced by `ToolCallRow.u`. */
  units: string[]
  /** Oldest first. */
  calls: ToolCallRow[]
}
