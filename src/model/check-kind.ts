/**
 * The kind of check a shell command runs. A check is either a checker program run directly (`tsc`,
 * `oxlint`, `./node_modules/.bin/tsc`), or a runner's script or subcommand (`pnpm test`,
 * `mise run specs:lint`, `pnpm lint:boards`, `pnpm --filter api typecheck`, `go test ./...`). A
 * wrapper such as `timeout 600` or `nice` is skipped, so the program it runs is judged. A word that
 * only happens to be `test` or `check` (`test -f x`, `grep test`, `git status --check`) is not a
 * check. Each part of a line joined by `&&`, `||`, `;` or `|` is judged on its own, and the first
 * part that runs a check decides.
 */

export type CheckKind = "typecheck" | "lint" | "format" | "test" | "build" | "check"

/**
 * A check: its kind, the segment of the line that runs it (so a label can name that segment), and
 * its key, the program and its arguments with wrappers, environment words and redirections left out.
 * Two runs with the same key are the same check.
 */
type Check = { kind: CheckKind; segment: string; key: string }

/** Checker programs. They are a check only when they are the program itself. */
const CHECKER_KIND: Record<string, CheckKind> = {
  tsc: "typecheck",
  tsgo: "typecheck",
  mypy: "typecheck",
  pyright: "typecheck",
  "svelte-check": "typecheck",
  oxlint: "lint",
  eslint: "lint",
  ruff: "lint",
  clippy: "lint",
  shellcheck: "lint",
  oxfmt: "format",
  prettier: "format",
  biome: "format",
  vitest: "test",
  jest: "test",
  pytest: "test",
  mocha: "test",
  playwright: "test",
}

/** Script and subcommand names that are a check after a runner, and the checkers above. */
const SCRIPT_KIND: Record<string, CheckKind> = {
  ...CHECKER_KIND,
  typecheck: "typecheck",
  lint: "lint",
  format: "format",
  "format:check": "format",
  test: "test",
  build: "build",
  check: "check",
}

/** Programs that run a script or a tool named after them. */
const RUNNERS: ReadonlySet<string> = new Set([
  "pnpm",
  "npm",
  "yarn",
  "bun",
  "bunx",
  "npx",
  "pnpx",
  "cargo",
  "go",
  "make",
  "uv",
  "poetry",
  "just",
  "mise",
])

/** Programs that run their arguments after a few words of their own. */
const WRAPPERS: ReadonlySet<string> = new Set([
  "timeout",
  "gtimeout",
  "nice",
  "time",
  "env",
  "command",
  "exec",
  "nohup",
])
/** Options of a wrapper that take the next word as their value (`timeout -s KILL 600`). */
const WRAPPER_VALUE: Record<string, ReadonlySet<string>> = {
  timeout: new Set(["-s", "-k"]),
  gtimeout: new Set(["-s", "-k"]),
  nice: new Set(["-n"]),
  env: new Set(["-u", "-C", "-S"]),
}

/** A word that sets an environment variable before the program: `CI=1 pnpm test`. */
const ENV_ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/

/** The command separators a line can join its parts with. */
const SEPARATORS = /&&|\|\||;|\|/

/** A heredoc: its body is data for the program that reads it, so it names no check. */
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1[^\n]*\n.*?\n[ \t]*\2\b/s

/**
 * The check a shell command runs, or null when no line runs one. Every line is a command, except
 * a heredoc body. The first part that runs a check decides.
 */
export function checkOf(command: string): Check | null {
  for (const line of command.replace(HEREDOC, " ").split("\n")) {
    for (const part of line.split(SEPARATORS)) {
      const check = checkOfPart(part)
      if (check !== null) {
        return { ...check, segment: part.trim() }
      }
    }
  }
  return null
}

/** The check a shell command runs, or null when no line runs one. */
export function checkKindOf(command: string): CheckKind | null {
  return checkOf(command)?.kind ?? null
}

/** The last path part of a program, so `./node_modules/.bin/tsc` is `tsc`. */
const basename = (program: string) => program.split("/").pop() ?? ""

/**
 * The program and its words after the wrappers: `timeout 600 pnpm test` is `pnpm test`. A
 * `command -v` probe runs nothing, so it has no words left.
 */
function unwrap(words: Array<string>): Array<string> {
  let rest = words
  while (rest[0] !== undefined && WRAPPERS.has(basename(rest[0]))) {
    const wrapper = basename(rest[0])
    const values = WRAPPER_VALUE[wrapper] ?? new Set<string>()
    rest = rest.slice(1)
    while (rest[0]?.startsWith("-")) {
      if (wrapper === "command" && /^-[vV]$/.test(rest[0])) {
        return []
      }
      rest = rest.slice(values.has(rest[0]) ? 2 : 1)
    }
    if (wrapper === "timeout" || wrapper === "gtimeout") {
      rest = rest.slice(1)
    }
  }
  return rest
}

/** The kind a script or subcommand word names: `lint`, `format:check`, `specs:lint`, `lint:boards`. */
function scriptKind(word: string): CheckKind | null {
  if (Object.hasOwn(SCRIPT_KIND, word)) {
    return SCRIPT_KIND[word] ?? null
  }
  // A suffixed script names its check in either part: `lint:boards`, `specs:lint`.
  for (const part of word.split(":")) {
    if (Object.hasOwn(SCRIPT_KIND, part)) {
      return SCRIPT_KIND[part] ?? null
    }
  }
  return null
}

/** A redirection word such as `2>&1`, `>out` or `&>log`: the command's words end before it. */
const REDIRECT = /^[0-9&]?>/

/** The check one command (no separators) runs, from its program and its words. */
function checkOfPart(part: string): Omit<Check, "segment"> | null {
  const words = part
    .trim()
    .replace(/^[({!\s]+/, "")
    .split(/\s+/)
    .filter((word) => word !== "" && !ENV_ASSIGN.test(word))
  const [program, ...rest] = unwrap(words)
  if (program === undefined) {
    return null
  }
  const bin = basename(program)
  const kind = kindOf(bin, rest)
  if (kind === null) {
    return null
  }
  const redirect = rest.findIndex((word) => REDIRECT.test(word))
  const args = redirect < 0 ? rest : rest.slice(0, redirect)
  return { kind, key: [bin, ...args].join(" ") }
}

/** The kind of a program and its words: a checker, a node test run, or a runner's script. */
function kindOf(bin: string, rest: Array<string>): CheckKind | null {
  if (Object.hasOwn(CHECKER_KIND, bin)) {
    return CHECKER_KIND[bin] ?? null
  }
  if (bin === "node") {
    return rest.includes("--test") ? "test" : null
  }
  if (!RUNNERS.has(bin)) {
    return null
  }
  for (const word of rest) {
    if (!word.startsWith("-")) {
      const kind = scriptKind(word)
      if (kind !== null) {
        return kind
      }
    }
  }
  return null
}
