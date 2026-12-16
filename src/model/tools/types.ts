import type { Call as WireCall, SortKey as WireSortKey } from "../../tool-types.ts"

/** A call as the GUI and the server work with it (wire shape: `wire/tools.ts`). */
export type Call = WireCall
export type SortKey = WireSortKey

export type ToolMetric = "calls" | "time" | "tokens"

export const SUBAGENT = "subagent"
export const isSub = (c: Pick<Call, "tool">) => c.tool === SUBAGENT
/** The tools that run a shell command. */
export const SHELL_TOOLS: ReadonlySet<string> = new Set(["shell", "bash"])
export const isShell = (c: Pick<Call, "tool">) => SHELL_TOOLS.has(c.tool)

/** The group names for calls that have nothing better to be split on. */
export const GROUP = {
  noExt: "(no ext)",
  url: "(url)",
  unknown: "(unknown)",
  shell: "(shell)",
  script: "(script)",
} as const
