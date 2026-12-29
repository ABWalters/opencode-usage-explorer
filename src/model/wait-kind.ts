/**
 * Whether a shell command waits rather than works. A wait is a command that only sleeps, watches,
 * or polls: `sleep 30`, `watch …`, `gh run watch`, `gh pr checks --watch`, or a `while`/`until`
 * loop that polls and sleeps. A command that does both is `mixed`, because its run time cannot
 * be split into waiting and work. A `flock` is also `mixed`: its run time covers both the wait for
 * the lock and the work done under it, and the two cannot be told apart from the call.
 *
 * The command is split on `&&`, `||`, `;`, `|`, `&` and newlines, and each part is judged on its
 * own. Quotes are not parsed, so a separator inside a quoted string splits the text too.
 */

export type WaitKind = "wait" | "mixed"

/** A part of a command's structure that is neither work nor a wait: `done`, `fi`, a brace. */
const CLOSERS: ReadonlySet<string> = new Set(["done", "fi", "esac", "}", ")"])
/** Words that open a part and can be dropped before the program is read: `do`, `then`, `{`. */
const OPENERS: ReadonlySet<string> = new Set(["do", "then", "else", "{", "(", "!"])
/** Programs that run another program: the one after them is the one that matters. */
const WRAPPERS: ReadonlySet<string> = new Set(["timeout", "nice", "env", "time", "command", "exec"])
/** Programs that only wait. An `until` header is the poll condition of a loop that sleeps. */
const WAIT_PROGRAMS: ReadonlySet<string> = new Set(["sleep", "watch", "wait", "until"])
/** Programs whose run time mixes waiting for a lock with the work done under it. */
const LOCK_PROGRAMS: ReadonlySet<string> = new Set(["flock"])

type PartKind = "wait" | "lock" | "work" | "neutral"

const SEPARATORS = /&&|\|\||;|\||\n|(?<![<>&])&(?![&>])/

/** The words of a part, without the environment assignments that come before the program. */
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

/** Whether one part of a command waits, locks, works, or is only structure. */
function partKind(part: string): PartKind {
  const words = wordsOf(part)
  if (words.length === 0) {
    return "neutral"
  }
  const program = programWords(words)
  const first = program[0] ?? ""
  if (CLOSERS.has(first)) {
    return "neutral"
  }
  if (program.length === 0) {
    return "neutral"
  }
  if (WAIT_PROGRAMS.has(first)) {
    return "wait"
  }
  if (LOCK_PROGRAMS.has(first)) {
    return "lock"
  }
  // The GitHub CLI polls until a run or check is done: `gh run watch`, `gh pr checks --watch`.
  if (first === "gh" && (program.includes("watch") || program.includes("--watch"))) {
    return "wait"
  }
  return "work"
}

/**
 * The wait kind of a whole shell command: `wait` when every part only waits, `mixed` when some
 * part waits or locks and the call is not all waiting, or null when no part waits or locks.
 */
export function waitKindOf(command: string): WaitKind | null {
  const kinds = command
    .split(SEPARATORS)
    .map(partKind)
    .filter((kind) => kind !== "neutral")
  if (kinds.length === 0 || kinds.every((kind) => kind === "work")) {
    return null
  }
  return kinds.every((kind) => kind === "wait") ? "wait" : "mixed"
}
