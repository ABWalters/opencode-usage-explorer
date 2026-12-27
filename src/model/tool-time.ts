import { createHash } from "node:crypto"
import type { ToolStatus } from "../wire/tools.ts"
import { SHELL_TOOLS, SUBAGENT } from "./tools/types.ts"

/**
 * Where tool time goes: run time per tool, the slowest calls, and shell commands that ran more than
 * once. A command is grouped by a hash of its label, so its text is never printed. The label is the
 * one the reader already masked and clipped, so two commands that match only up to the clip count
 * as the same.
 */

type TimedCall = {
  session: string
  tool: string
  /** The call's label, read only to be hashed. */
  label: string
  /** When the call was created, ms. */
  at: number
  /** Run time, ms; 0 when it never finished. */
  ms: number
  status: ToolStatus
}

export type ToolTime = {
  calls: number
  totalMs: number
  byTool: Array<{ tool: string; calls: number; totalMs: number; maxMs: number; errors: number }>
  slowest: Array<Omit<TimedCall, "label">>
  repeated: Array<{ tool: string; hash: string; calls: number; totalMs: number }>
}

/** Hex characters kept from the command hash: enough to tell commands apart in one report. */
const HASH_LENGTH = 12

/** A short hash of a command label. The label itself is never kept or printed. */
export const commandHash = (label: string) =>
  createHash("sha256").update(label).digest("hex").slice(0, HASH_LENGTH)

const byTotalThenName = (
  a: { totalMs: number; tool?: string },
  b: { totalMs: number; tool?: string },
) => b.totalMs - a.totalMs || (a.tool ?? "").localeCompare(b.tool ?? "")

/**
 * Sums the calls. `slowest` and `repeated` are cut to the given sizes. Subagent calls are left out:
 * their run time is the child session's own work, and the child's calls already count it.
 */
export function toolTimeOf(
  allCalls: Array<TimedCall>,
  limits: { slowest: number; repeated: number },
): ToolTime {
  const calls = allCalls.filter((call) => call.tool !== SUBAGENT)
  const tools = new Map<
    string,
    { tool: string; calls: number; totalMs: number; maxMs: number; errors: number }
  >()
  const repeats = new Map<string, { tool: string; hash: string; calls: number; totalMs: number }>()
  for (const call of calls) {
    const row = tools.get(call.tool) ?? {
      tool: call.tool,
      calls: 0,
      totalMs: 0,
      maxMs: 0,
      errors: 0,
    }
    row.calls++
    row.totalMs += call.ms
    row.maxMs = Math.max(row.maxMs, call.ms)
    row.errors += call.status === "ok" ? 0 : 1
    tools.set(call.tool, row)
    if (SHELL_TOOLS.has(call.tool) && call.label !== "") {
      const hash = commandHash(call.label)
      const key = `${call.tool}\u0000${hash}`
      const repeat = repeats.get(key) ?? { tool: call.tool, hash, calls: 0, totalMs: 0 }
      repeat.calls++
      repeat.totalMs += call.ms
      repeats.set(key, repeat)
    }
  }
  const byTool = [...tools.values()].sort(byTotalThenName)
  const slowest = [...calls]
    .sort((a, b) => b.ms - a.ms || a.at - b.at)
    .slice(0, limits.slowest)
    .map(({ label: _label, ...call }) => call)
  return {
    calls: calls.length,
    totalMs: calls.reduce((sum, call) => sum + call.ms, 0),
    byTool,
    slowest,
    repeated: [...repeats.values()]
      .filter((repeat) => repeat.calls >= 2)
      .sort(byTotalThenName)
      .slice(0, limits.repeated),
  }
}
