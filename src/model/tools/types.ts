import type { Call as WireCall, SortKey as WireSortKey } from "../../tool-types.ts"

/** A call as the GUI and the server work with it (wire shape: `wire/tools.ts`). */
export type Call = WireCall
export type SortKey = WireSortKey

export type ToolMetric = "calls" | "time" | "tokens"

export const SUBAGENT = "subagent"
export const isSub = (c: Pick<Call, "tool">) => c.tool === SUBAGENT
