import type { Call, ToolStatus } from "../../wire/tools.ts"
import type { Check } from "../check-kind.ts"
import type { WaitKind } from "../wait-kind.ts"

export type ToolMetric = "calls" | "time" | "tokens"

export const SUBAGENT = "subagent"
/** The tool that asks the user a question: its run time is a wait for the user, not work. */
export const QUESTION = "question"
export const isSub = (c: Pick<Call, "tool">) => c.tool === SUBAGENT
/** The tools that run a shell command. */
export const SHELL_TOOLS: ReadonlySet<string> = new Set(["shell", "bash"])
/** The tools that change a file. */
export const EDIT_TOOLS: ReadonlySet<string> = new Set(["edit", "write", "patch"])
export const isShell = (c: Pick<Call, "tool">) => SHELL_TOOLS.has(c.tool)

/** The group names for calls that have nothing better to be split on. */
export const GROUP = {
  noExt: "(no ext)",
  url: "(url)",
  unknown: "(unknown)",
  shell: "(shell)",
  script: "(script)",
} as const

/** One tool call as read from the database. Lean on purpose: numbers, and text cut and masked. */
export type ToolCallRow = {
  /** Index into `ToolCallsData.units`: the session that made the call. */
  u: number
  tool: string
  /** What the call acted on, from its input: a command, path, pattern, URL, query or task. */
  label: string
  /**
   * A shell call's check, read from its whole masked command and its workdir: null when the
   * command runs no check. Absent for other tools.
   */
  check?: Check | null
  /**
   * A shell call that waits (`wait`: it only sleeps, watches or polls) or may wait without a way to
   * tell it from work (`mixed`). Absent for other tools and for shell calls that only work.
   */
  wait?: WaitKind
  /** The agent type a subagent call dispatched (explore, general…); only on `subagent` calls. */
  sub?: string
  /** When the call was created, ms. */
  at: number
  /** Run time in ms (completed minus ran); 0 when it never finished. */
  ms: number
  /** Characters of the result text; the estimate of tokens comes from them. */
  chars: number
  /** True when a shell result was saved to a file and the model saw its header and tail. */
  spilled?: boolean
  status: ToolStatus
  /** The shell exit code, when it is not 0. */
  exit?: number
  /** For a subagent call: the child session's id, whose usage is exact. */
  child?: string
  /** The agent of the assistant message that made the call. */
  agent?: string
  /** The call never finished (no completion time); `ms` is then 0 and means nothing. */
  unfinished?: true
  /** Detail reads only: the assistant message that made the call. */
  message?: string
  /** Detail reads only: the file an edit, write or read acted on, masked and cut. */
  path?: string
  /** Detail reads only: lines an edit or patch changed (added plus deleted), or a write wrote. */
  changedLines?: number
  /** Detail reads only: the whole input label's length in characters, before any cut. */
  inputChars?: number
  /** Detail reads only: the error text of a failed call, masked and cut. */
  error?: string
}

/** The raw calls of a session tree; server side only. */
export type ToolCallsData = {
  /** The root session the calls belong to. */
  id: string
  /** Session ids of the tree, referenced by `ToolCallRow.u`. */
  units: Array<string>
  /** Oldest first. */
  calls: Array<ToolCallRow>
}
