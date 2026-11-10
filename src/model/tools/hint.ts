import type { ShellHint } from "../../tool-types.ts"
import type { Call } from "./types.ts"

/** Shell commands that the read, grep and glob tools do without a shell. */
const READERS = new Set(["cat", "sed", "grep", "egrep", "rg", "ls", "head", "tail", "find", "fd"])

/**
 * Set when enough shell calls are file reads, searches or listings: how many, of how many, and which
 * commands (most used first). Null when there are few, so the hint stays out of the way.
 */
export function shellHint(calls: Call[], min = 10, share = 0.1): ShellHint | null {
  const shell = calls.filter((c) => c.tool === "shell" || c.tool === "bash")
  const counts = new Map<string, number>()
  for (const c of shell)
    if (READERS.has(c.group)) counts.set(c.group, (counts.get(c.group) ?? 0) + 1)
  const n = [...counts.values()].reduce((a, b) => a + b, 0)
  if (n < min || n < shell.length * share) return null
  const names = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k)
  return { n, of: shell.length, names: names.slice(0, 4) }
}
