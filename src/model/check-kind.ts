/**
 * The kind of check a shell command runs. A check is either a checker program run directly (`tsc`,
 * `oxlint`, `./node_modules/.bin/tsc`), or a runner's script or subcommand (`pnpm test`,
 * `mise run specs:lint`, `pnpm lint:boards`, `pnpm --filter api typecheck`, `go test ./...`). A
 * wrapper such as `timeout 600` or `nice` is skipped, so the program it runs is judged. A word that
 * only happens to be `test` or `check` (`test -f x`, `grep test`, `git status --check`) is not a
 * check, and neither is a package command (`pnpm add vitest`). The shell's own reading decides
 * what a command is: quoted text, heredoc bodies and backslash-joined lines are read as the shell
 * reads them. A subshell `( … )` and a `$( … )` substitution are commands. Each command is judged
 * on its own, in order, and the first one that runs a check decides.
 */

export type CheckKind = "typecheck" | "lint" | "format" | "test" | "build" | "check"

/**
 * A check: its kind, the segment of the command that runs it (so a label can name that segment),
 * and its key: the program and its arguments with wrappers, environment words and redirections left
 * out, after `cd <dir> &&` when a `cd` in the same call set the directory. Two runs with the same
 * key are the same check.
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
  fmt: "format",
  "format:check": "format",
  test: "test",
  build: "build",
  check: "check",
  ci: "check",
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
  "turbo",
  "nx",
])

/** Runner options that take a value. The word after one is its value, never a task or script. */
const NO_VALUES: ReadonlySet<string> = new Set()
const RUNNER_VALUE: Record<string, ReadonlySet<string>> = {
  mise: new Set(["-C", "--cd", "-E", "--env", "-j", "--jobs"]),
  pnpm: new Set(["--filter", "-F", "--dir", "-C"]),
  npm: new Set(["--workspace", "-w", "--prefix"]),
  bun: new Set(["--cwd", "--filter"]),
  yarn: new Set(["--cwd"]),
  cargo: new Set([
    "-p",
    "--package",
    "--manifest-path",
    "-F",
    "--features",
    "--bin",
    "--example",
    "--test",
  ]),
  just: new Set(["-f", "--justfile", "-d", "--working-directory"]),
  uv: new Set(["--project", "--directory"]),
  make: new Set(["-f", "-C"]),
}

/** Subcommands that manage packages, not run a check: `pnpm add vitest` installs, it does not test. */
const NOT_RUNS: ReadonlySet<string> = new Set([
  "install",
  "i",
  "add",
  "remove",
  "rm",
  "uninstall",
  "un",
  "update",
  "up",
  "search",
  "s",
  "info",
  "view",
  "outdated",
  "audit",
  "publish",
  "init",
  "link",
  "unlink",
  "pack",
  "login",
  "logout",
  "config",
  "cache",
  "why",
  "ls",
  "list",
  "prune",
  "dedupe",
  "pm",
  "ci",
])

/** Subcommands whose next word is the script or program that runs: `pnpm run lint`, `uv run pytest`. */
const RUN_WORDS: ReadonlySet<string> = new Set(["run", "run-script", "r", "exec", "x", "dlx"])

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
  "flock",
])
/** Options of a wrapper that take the next word as their value (`timeout --signal KILL 600`). */
const WRAPPER_VALUE: Record<string, ReadonlySet<string>> = {
  timeout: new Set(["-s", "-k", "--signal", "--kill-after"]),
  gtimeout: new Set(["-s", "-k", "--signal", "--kill-after"]),
  nice: new Set(["-n"]),
  env: new Set(["-u", "-C", "-S"]),
  flock: new Set(["-w", "-E", "--timeout", "--conflict-exit-code"]),
}

/** Shell reserved words that can open a command: `{ pnpm test; }`, `! pnpm lint`. */
const RESERVED: ReadonlySet<string> = new Set(["{", "}", "!"])

/** A word that sets an environment variable: `CI=1 pnpm test`. */
const ENV_ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/

/** A redirection's file descriptor, such as the `2` of `2>&1`: the word is dropped with it. */
const FD = /^\d+$/

type SimpleCommand = { words: Array<string>; text: string }

const isSpace = (ch: string) => ch === " " || ch === "\t" || ch === "\r"

/**
 * The simple commands of a shell call, in order, each with the source text that wrote it. Words are
 * read with their quotes removed; a quoted newline or separator is data. A backslash-newline joins
 * two lines. Redirection operators and their targets are dropped. A heredoc body is skipped, and
 * each heredoc's delimiter is read from its marker, so several heredocs in one call all skip.
 */
function simpleCommands(source: string): Array<SimpleCommand> {
  const commands: Array<SimpleCommand> = []
  let words: Array<string> = []
  let word: string | undefined
  let start = -1
  // What the next word is: dropped (a redirection target) or a heredoc delimiter.
  let pending: { kind: "drop" } | { kind: "heredoc"; strip: boolean } | undefined
  let heredocs: Array<{ delim: string; strip: boolean }> = []
  let i = 0

  const endWord = () => {
    if (word === undefined) {
      return
    }
    if (pending?.kind === "heredoc") {
      heredocs.push({ delim: word, strip: pending.strip })
    } else if (pending === undefined) {
      words.push(word)
    }
    pending = undefined
    word = undefined
  }
  const endCommand = (end: number) => {
    endWord()
    if (words.length > 0) {
      commands.push({ words, text: source.slice(start, end) })
    }
    words = []
    start = -1
    pending = undefined
  }

  while (i < source.length) {
    const ch = source[i] ?? ""
    if (start < 0 && !isSpace(ch)) {
      start = i
    }
    if (ch === "\n") {
      endCommand(i)
      i = heredocs.length > 0 ? skipBodies(source, i + 1, heredocs) : i + 1
      heredocs = []
    } else if (isSpace(ch)) {
      endWord()
      i++
    } else if (ch === "\\") {
      const next = source[i + 1]
      if (next === "\n") {
        i += 2
      } else {
        word = (word ?? "") + (next ?? "")
        i += 2
      }
    } else if (ch === "'") {
      const close = source.indexOf("'", i + 1)
      const end = close === -1 ? source.length : close
      word = (word ?? "") + source.slice(i + 1, end)
      i = end + 1
    } else if (ch === '"') {
      word = word ?? ""
      i++
      while (i < source.length && source[i] !== '"') {
        const c = source[i] ?? ""
        const next = source[i + 1] ?? ""
        if (c === "\\" && next !== "") {
          if (next !== "\n") {
            word += '"\\$`'.includes(next) ? next : c + next
          }
          i += 2
        } else {
          word += c
          i++
        }
      }
      i++
    } else if (ch === "#" && word === undefined) {
      const end = source.indexOf("\n", i)
      i = end === -1 ? source.length : end
    } else if (ch === "$" && source[i + 1] === "(") {
      // A command substitution is a command of its own: its `(` ends the words before it.
      endWord()
      i++
    } else if (ch === "<" && source.startsWith("<<", i)) {
      endWord()
      if (source[i + 2] === "<") {
        pending = { kind: "drop" }
        i += 3
      } else {
        const strip = source[i + 2] === "-"
        pending = { kind: "heredoc", strip }
        i += strip ? 3 : 2
      }
    } else if (ch === ">" || ch === "<" || (ch === "&" && source[i + 1] === ">")) {
      if (word !== undefined && FD.test(word)) {
        word = undefined
      } else {
        endWord()
      }
      while (source[i] === ">" || source[i] === "<" || source[i] === "&") {
        i++
      }
      pending = { kind: "drop" }
    } else if (ch === "&" && source[i + 1] === "&") {
      endCommand(i)
      i += 2
    } else if (ch === "|" && source[i + 1] === "|") {
      endCommand(i)
      i += 2
    } else if (ch === ";" || ch === "|" || ch === "&" || ch === "(" || ch === ")" || ch === "`") {
      endCommand(i)
      i++
    } else {
      word = (word ?? "") + ch
      i++
    }
  }
  endCommand(source.length)
  return commands
}

/** The index after the bodies of `heredocs`, which start at `from`: each ends at its delimiter line. */
function skipBodies(
  source: string,
  from: number,
  heredocs: Array<{ delim: string; strip: boolean }>,
): number {
  let at = from
  for (const { delim, strip } of heredocs) {
    while (at < source.length) {
      const end = source.indexOf("\n", at)
      const line = source.slice(at, end === -1 ? source.length : end)
      at = end === -1 ? source.length : end + 1
      if ((strip ? line.replace(/^\t+/, "") : line) === delim) {
        break
      }
    }
  }
  return at
}

/**
 * The check a shell command runs, or null when no command runs one. The first command that runs a
 * check decides. A `cd` before it sets the directory its key names.
 */
export function checkOf(command: string): Check | null {
  let cwd: string | undefined
  for (const { words, text } of simpleCommands(command)) {
    const [program, ...rest] = unwrap(words)
    if (program !== undefined && basename(program) === "cd") {
      cwd = rest[0] ?? "~"
      continue
    }
    const check = checkOfWords(words, cwd)
    if (check !== null) {
      return { ...check, segment: text.replaceAll("\\\n", " ").replaceAll(/\s+/g, " ").trim() }
    }
  }
  return null
}

/** The check a shell command runs, or null when no command runs one. */
export function checkKindOf(command: string): CheckKind | null {
  return checkOf(command)?.kind ?? null
}

/** The last path part of a program, so `./node_modules/.bin/tsc` is `tsc`. */
const basename = (program: string) => program.split("/").pop() ?? ""

/**
 * The program and its words after the reserved words, environment assignments and wrappers:
 * `timeout 600 pnpm test` is `pnpm test`. A `command -v` probe runs nothing, so it has no words left.
 */
function unwrap(words: Array<string>): Array<string> {
  let rest = words
  for (;;) {
    while (rest[0] !== undefined && (RESERVED.has(rest[0]) || ENV_ASSIGN.test(rest[0]))) {
      rest = rest.slice(1)
    }
    const first = rest[0]
    if (first === undefined || !WRAPPERS.has(basename(first))) {
      return rest
    }
    const wrapper = basename(first)
    const values = WRAPPER_VALUE[wrapper] ?? NO_VALUES
    rest = rest.slice(1)
    for (let word = rest[0]; word !== undefined; word = rest[0]) {
      if (wrapper === "command" && /^-[vV]$/.test(word)) {
        return []
      }
      if (word.startsWith("-")) {
        rest = rest.slice(values.has(word) ? 2 : 1)
      } else if (wrapper === "env" && ENV_ASSIGN.test(word)) {
        rest = rest.slice(1)
      } else {
        break
      }
    }
    if (wrapper === "timeout" || wrapper === "gtimeout" || wrapper === "flock") {
      // The duration (timeout) or the lock file (flock), which comes before the command.
      rest = rest.slice(1)
    }
  }
}

/** The kind a script or subcommand word names: `lint`, `format:check`, `specs:lint`, `lint:boards`. */
function scriptKind(word: string | undefined): CheckKind | null {
  if (word === undefined) {
    return null
  }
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

/** The check one command (its words after wrappers) runs, with the key it names. */
function checkOfWords(
  words: Array<string>,
  cwd: string | undefined,
): Omit<Check, "segment"> | null {
  const [program, ...rest] = unwrap(words)
  if (program === undefined) {
    return null
  }
  const bin = basename(program)
  const kind = kindOf(bin, rest)
  if (kind === null) {
    return null
  }
  const key = [bin, ...rest].join(" ")
  return { kind, key: cwd === undefined ? key : `cd ${cwd} && ${key}` }
}

/** Flags that ask for help or print a setting, so the command runs no check. */
const NOT_RUN_FLAGS: ReadonlySet<string> = new Set([
  "--help",
  "-h",
  "--version",
  "-V",
  "--print-config",
])

/** The check a `python -m` module runs: `python3 -m unittest`. */
const PYTHON_MODULE_KIND: Record<string, CheckKind> = {
  unittest: "test",
  pytest: "test",
  mypy: "typecheck",
  ruff: "lint",
}

/** A word of a command's words, with its index in them, so the words after it can be read. */
type Positional = { word: string; index: number }

/** The words that are not flags or flag values, each with its index in `rest`. */
function positionals(rest: Array<string>, values: ReadonlySet<string>): Array<Positional> {
  const out: Array<Positional> = []
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] ?? ""
    if (word.startsWith("-")) {
      if (values.has(word)) {
        i++
      }
    } else {
      out.push({ word, index: i })
    }
  }
  return out
}

/** A program that runs its own words: a runner, a checker, or node. */
const isProgram = (name: string) =>
  RUNNERS.has(name) || Object.hasOwn(CHECKER_KIND, name) || name === "node"

/** The kind of a program and its words, or null when they run no check. */
function kindOf(bin: string, rest: Array<string>): CheckKind | null {
  if (rest.some((word) => NOT_RUN_FLAGS.has(word))) {
    return null
  }
  if (Object.hasOwn(CHECKER_KIND, bin)) {
    return checkerKind(bin, rest)
  }
  if (bin === "node") {
    return rest.includes("--test") ? "test" : null
  }
  if (/^python3?$/.test(bin)) {
    const at = rest.indexOf("-m")
    const module = at < 0 ? undefined : rest[at + 1]
    return module !== undefined && Object.hasOwn(PYTHON_MODULE_KIND, module)
      ? (PYTHON_MODULE_KIND[module] ?? null)
      : null
  }
  if (!RUNNERS.has(bin)) {
    return null
  }
  const words = positionals(rest, RUNNER_VALUE[bin] ?? NO_VALUES)
  const first = words[0]
  if (first === undefined || NOT_RUNS.has(first.word)) {
    return null
  }
  if (RUN_WORDS.has(first.word)) {
    // The next word that is not a tool spec (`node@24`) names the script or program that runs.
    const next = words.slice(1).find((word) => !word.word.includes("@"))
    return next === undefined ? null : runOf(next, rest)
  }
  return runOf(first, rest)
}

/** What a runner's word runs: a program, with the words after it, or a script by its name. */
function runOf(word: Positional, rest: Array<string>): CheckKind | null {
  const name = basename(word.word)
  return isProgram(name) ? kindOf(name, rest.slice(word.index + 1)) : scriptKind(word.word)
}

/** A checker's kind. `playwright` runs a check only as `playwright test`; other words are not runs. */
function checkerKind(bin: string, rest: Array<string>): CheckKind | null {
  if (bin === "playwright") {
    return positionals(rest, NO_VALUES)[0]?.word === "test" ? "test" : null
  }
  return CHECKER_KIND[bin] ?? null
}
