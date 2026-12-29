/**
 * Whether a shell command waits rather than works. A wait is a command that only sleeps or watches:
 * `sleep 30`, `watch …`, `wait $pid`, `gh run watch`, `gh pr checks --watch`. A loop that sleeps is
 * a poll: its read-only checks (`curl`, `grep`, `gh pr checks`, `[`, `test`, …) wait too, because
 * they only ask whether the thing is done yet. The loop's header and `cd` are structure, not work.
 *
 * A command that also works is `mixed`: its run time cannot be split into waiting and work. Work
 * inside a poll loop (`pnpm test` in `until pnpm test; do sleep 2; done`) makes the call mixed, not a
 * wait. A `flock` is also `mixed`: its run time covers both the wait for the lock and the work under
 * it. `--watch` counts only for `gh`: other tools' watch modes (`tsc --watch`) are long-running work.
 *
 * The command is split on `&&`, `||`, `;`, `|`, `&` and newlines, and each part is judged on its own.
 * Quotes are not parsed, so a separator inside a quoted string splits the text too.
 */

export type WaitKind = "wait" | "mixed"

/** Parts that are structure, not work: closers, and the list of a `for` loop. Loop headers open a loop. */
const CLOSERS: ReadonlySet<string> = new Set(["done", "fi", "esac", "}", ")"])
const LOOP_HEADERS: ReadonlySet<string> = new Set(["for", "while", "until"])
/** Shell structure that does no work of its own: changing directory, leaving a loop early. */
const STRUCTURE: ReadonlySet<string> = new Set(["cd", "break", "continue"])
/** Words that open a part and can be dropped before the program is read: `do`, `then`, `{`. */
const OPENERS: ReadonlySet<string> = new Set(["do", "then", "else", "{", "(", "!"])
/** Programs that run another program: the one after them is the one that matters. */
const WRAPPERS: ReadonlySet<string> = new Set(["timeout", "nice", "env", "time", "command", "exec"])
/** Programs that only wait. */
const WAIT_PROGRAMS: ReadonlySet<string> = new Set(["sleep", "watch", "wait"])
/** Programs whose run time mixes waiting for a lock with the work done under it. */
const LOCK_PROGRAMS: ReadonlySet<string> = new Set(["flock"])
/** Read-only probes: inside a poll loop they only ask whether the thing is done yet. */
const POLL_PROBES: ReadonlySet<string> = new Set([
  "curl",
  "grep",
  "test",
  "[",
  "jq",
  "head",
  "tail",
  "cat",
  "ls",
  "stat",
  "wc",
  "pgrep",
])
/** GitHub CLI status reads: `gh run view`, `gh pr checks`, and so on. */
const GH_PROBE_GROUPS: ReadonlySet<string> = new Set(["run", "pr", "workflow"])
const GH_PROBE_VERBS: ReadonlySet<string> = new Set(["view", "list", "checks", "status"])

type Row = { words: Array<string>; first: string; inLoop: boolean }
type PartKind = "wait" | "lock" | "work" | "neutral"

const SEPARATORS = /&&|\|\||;|\||\n|(?<![<>&])&(?![&>])/

/** The words of a part. */
function wordsOf(part: string): Array<string> {
  return part
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "")
}

/** Drops openers, then wrappers with their options and values, so the program is the first word. */
function programWords(words: Array<string>): Array<string> {
  let rest = words
  for (let changed = true; changed;) {
    changed = false
    while (
      rest.length > 0 &&
      (OPENERS.has(rest[0] ?? "") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(rest[0] ?? ""))
    ) {
      rest = rest.slice(1)
      changed = true
    }
    if (rest.length > 0 && WRAPPERS.has(rest[0] ?? "")) {
      rest = rest.slice(1)
      // Options and a duration or value come next: skip them, the program is the first other word.
      while (rest.length > 0 && (rest[0] ?? "").startsWith("-")) {
        rest = rest.slice(1)
      }
      if ((rest[0] ?? "").match(/^[\d.]+[smhd]?$/)) {
        rest = rest.slice(1)
      }
      changed = true
    }
  }
  return rest
}

/** A part that only waits, or locks, by its own program: no loop context is needed for it. */
function basicKind(words: Array<string>): PartKind {
  const first = words[0] ?? ""
  if (WAIT_PROGRAMS.has(first)) {
    return "wait"
  }
  if (LOCK_PROGRAMS.has(first)) {
    return "lock"
  }
  // The GitHub CLI polls until a run or check is done: `gh run watch`, `gh pr checks --watch`.
  if (first === "gh" && (words.includes("watch") || words.includes("--watch"))) {
    return "wait"
  }
  return "work"
}

/** Whether a read-only probe that a poll loop runs (see POLL_PROBES). */
function isPollProbe(words: Array<string>): boolean {
  const [first = "", second = "", third = ""] = words
  if (POLL_PROBES.has(first)) {
    return true
  }
  return first === "gh" && GH_PROBE_GROUPS.has(second) && GH_PROBE_VERBS.has(third)
}

/** The kind of one part: structure, a wait, a lock, or work. `pollLoop` says a loop sleeps. */
function partKind(row: Row, pollLoop: boolean): PartKind {
  if (row.words.length === 0 || CLOSERS.has(row.first) || row.first === "for") {
    return "neutral"
  }
  // A `while` or `until` header is the loop's condition: judged as a body part is, so work in it counts.
  if (row.first === "while" || row.first === "until") {
    const condition = programWords(row.words.slice(1))
    if (condition.length === 0) {
      return "neutral"
    }
    return pollLoop && isPollProbe(condition) ? "wait" : "work"
  }
  if (STRUCTURE.has(row.first)) {
    return "neutral"
  }
  const basic = basicKind(row.words)
  if (basic !== "work") {
    return basic
  }
  return pollLoop && row.inLoop && isPollProbe(row.words) ? "wait" : "work"
}

/**
 * The wait kind of a whole shell command: `wait` when every part only waits, `mixed` when some part
 * waits or locks and the call is not all waiting, or null when no part waits or locks.
 */
export function waitKindOf(command: string): WaitKind | null {
  // Each part knows whether it sits inside a loop, from the loop headers and `done` before it.
  let depth = 0
  const rows: Array<Row> = command.split(SEPARATORS).map((part) => {
    const words = programWords(wordsOf(part))
    const first = words[0] ?? ""
    const inLoop = depth > 0 || LOOP_HEADERS.has(first)
    if (LOOP_HEADERS.has(first)) {
      depth++
    } else if (first === "done") {
      depth = Math.max(0, depth - 1)
    }
    return { words, first, inLoop }
  })
  // A loop that sleeps is a poll: its probes wait with it.
  const pollLoop = rows.some((row) => row.inLoop && basicKind(row.words) === "wait")
  const kinds = rows.flatMap((row) => {
    const kind = partKind(row, pollLoop)
    return kind === "neutral" ? [] : [kind]
  })
  if (kinds.length === 0 || kinds.every((kind) => kind === "work")) {
    return null
  }
  return kinds.every((kind) => kind === "wait") ? "wait" : "mixed"
}
