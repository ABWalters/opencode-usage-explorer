import type { ToolStatus } from "../wire/tools.ts"
import { QUESTION, SHELL_TOOLS, SUBAGENT } from "./tools/types.ts"

/**
 * Where tool time goes: run time per tool, the slowest calls, and shell commands that ran more than
 * once. A command is grouped by a keyed hash of its label (`hash` is supplied by the caller), and
 * shown as its label. The label is the one the reader already masked and clipped, so secrets are
 * never in it; two commands that match only up to the clip count as the same.
 *
 * Three kinds of call are not tool time. A subagent call's run time is its child's own work, which
 * the child's calls count. A question's run time is a wait for the user, reported as `questionMs`.
 * An unfinished call has no run time at all; it is counted with its own status.
 */

type TimedCall = {
  session: string
  tool: string
  /** The call's label, read only to be hashed. */
  label: string
  /** The agent of the message that made the call, when known. */
  agent?: string
  /** When the call was created, ms. */
  at: number
  /** Run time, ms; null when the call never finished. */
  ms: number | null
  status: ToolStatus | "unfinished"
}

export type ToolTime = {
  /** Tool calls counted in run time: finished or not, subagent and question calls left out. */
  calls: number
  /** Run time of the finished calls, ms. */
  totalMs: number
  /** Calls that never finished; they have no run time. */
  unfinished: number
  /** Run time of the questions put to the user, ms. A wait for the user, not tool work. */
  questionMs: number
  byTool: Array<{
    tool: string
    calls: number
    totalMs: number
    maxMs: number
    errors: number
    unfinished: number
  }>
  /** Unfinished calls first, then the longest finished calls. */
  slowest: Array<{
    session: string
    tool: string
    /** When the call started, ISO 8601. */
    startedAt: string
    runMs: number | null
    status: ToolStatus | "unfinished"
    /** The masked command of a shell call; null for other tools. */
    command: string | null
  }>
  repeated: Array<{
    tool: string
    hash: string
    /** The masked command, as every call in the group ran it. */
    command: string | null
    calls: number
    totalMs: number
  }>
}

/** The command as the reader masked it, or null when the label is empty. */
const commandOf = (label: string): string | null => (label === "" ? null : label)

const byTotalThenName = (
  a: { totalMs: number; tool?: string },
  b: { totalMs: number; tool?: string },
) => b.totalMs - a.totalMs || (a.tool ?? "").localeCompare(b.tool ?? "")

/** Sums the calls. `slowest` and `repeated` are cut to the given sizes. */
export function toolTimeOf(
  allCalls: Array<TimedCall>,
  options: { slowest: number; repeated: number; hash: (label: string) => string },
): ToolTime {
  const questions = allCalls.filter((call) => call.tool === QUESTION)
  const calls = allCalls.filter((call) => call.tool !== SUBAGENT && call.tool !== QUESTION)
  const tools = new Map<string, ToolTime["byTool"][number]>()
  const repeats = new Map<
    string,
    { tool: string; hash: string; command: string | null; calls: number; totalMs: number }
  >()
  for (const call of calls) {
    const row = tools.get(call.tool) ?? {
      tool: call.tool,
      calls: 0,
      totalMs: 0,
      maxMs: 0,
      errors: 0,
      unfinished: 0,
    }
    row.calls++
    if (call.ms === null) {
      row.unfinished++
    } else {
      row.totalMs += call.ms
      row.maxMs = Math.max(row.maxMs, call.ms)
      row.errors += call.status === "ok" ? 0 : 1
    }
    tools.set(call.tool, row)
    if (SHELL_TOOLS.has(call.tool) && call.label !== "") {
      const hash = options.hash(call.label)
      const key = `${call.tool}\u0000${hash}`
      const repeat = repeats.get(key) ?? {
        tool: call.tool,
        hash,
        command: commandOf(call.label),
        calls: 0,
        totalMs: 0,
      }
      repeat.calls++
      repeat.totalMs += call.ms ?? 0
      repeats.set(key, repeat)
    }
  }
  const byTool = [...tools.values()].sort(byTotalThenName)
  const slowest = [...calls]
    .sort(
      (a, b) =>
        (a.ms === null ? 0 : 1) - (b.ms === null ? 0 : 1) ||
        (b.ms ?? 0) - (a.ms ?? 0) ||
        a.at - b.at,
    )
    .slice(0, options.slowest)
    .map((call) => ({
      session: call.session,
      tool: call.tool,
      startedAt: new Date(call.at).toISOString(),
      runMs: call.ms,
      status: call.status,
      command: SHELL_TOOLS.has(call.tool) ? commandOf(call.label) : null,
    }))
  return {
    calls: calls.length,
    totalMs: calls.reduce((sum, call) => sum + (call.ms ?? 0), 0),
    unfinished: calls.filter((call) => call.ms === null).length,
    questionMs: questions.reduce((sum, call) => sum + (call.ms ?? 0), 0),
    byTool,
    slowest,
    repeated: [...repeats.values()]
      .filter((repeat) => repeat.calls >= 2)
      .sort(byTotalThenName)
      .slice(0, options.repeated),
  }
}
