import type { ShellHint } from "../../wire/tools.ts"
import { isShell } from "./types.ts"
import type { Call } from "../../wire/tools.ts"
import { byCountThenName } from "../sort.ts"

/** Fewest reader calls, and their least share of all shell calls, for the hint to show. */
const MIN_CALLS = 10
const MIN_SHARE = 0.1
/** Shell commands that the read, grep and glob tools do without a shell. */
const READERS = new Set(["cat", "sed", "grep", "egrep", "rg", "ls", "head", "tail", "find", "fd"])

/**
 * Set when enough shell calls are file reads, searches or listings: how many, of how many, and which
 * commands (most used first). Null when there are few, so the hint stays out of the way.
 */
export function shellHint(calls: Array<Call>): ShellHint | null {
  const shell = calls.filter((c) => isShell(c))
  const counts = new Map<string, number>()
  for (const c of shell) {
    if (READERS.has(c.group)) {
      counts.set(c.group, (counts.get(c.group) ?? 0) + 1)
    }
  }
  const n = [...counts.values()].reduce((a, b) => a + b, 0)
  if (n < MIN_CALLS || n < shell.length * MIN_SHARE) {
    return null
  }
  const names = [...counts]
    .sort(
      byCountThenName(
        ([, n]) => n,
        ([name]) => name,
      ),
    )
    .map(([k]) => k)
  return { n, of: shell.length, names: names.slice(0, 4) }
}
