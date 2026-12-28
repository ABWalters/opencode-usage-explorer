/**
 * The shape of a shell command: its program, and its subcommand when the program is one whose
 * subcommands are known plain words. Arguments, paths, env assignments, URLs, values and wrapped
 * commands are never returned. Anything that does not fit the shape returns null, so the caller
 * shows a dash. The label is already masked and cut by the reader; this is a second, stricter
 * filter that runs before anything is printed.
 */

/** A program name: lowercase words, digits and dashes. No dots, slashes or underscores. */
const PROGRAM = /^[a-z][a-z0-9-]{0,23}$/

/** A run of four or more digits looks like an ID or a key, so a word with one is not shown. */
const LONG_DIGITS = /\d{4,}/

/** Operators that chain commands or substitute text. A chained or substituted command is not shown. */
const COMPOUND = /[;&|`\n\r]|\$\(|<\(|>\(/

/**
 * Programs that run another command or change where or how it runs. Their own name is not shown,
 * because the command they run is the part that must not leak.
 */
const WRAPPERS = new Set([
  "env",
  "sudo",
  "doas",
  "su",
  "runuser",
  "bash",
  "sh",
  "zsh",
  "fish",
  "dash",
  "ksh",
  "cd",
  "pushd",
  "popd",
  "time",
  "nohup",
  "nice",
  "ionice",
  "timeout",
  "stdbuf",
  "xargs",
  "exec",
  "command",
  "builtin",
  "eval",
  "source",
  "watch",
  "script",
  "ssh",
  "npx",
  "bunx",
  "pnpx",
  "uvx",
  "chroot",
])

/**
 * The subcommands shown for each program. A subcommand outside this list is not shown: the
 * program alone is. Every entry is a plain lowercase word, so none can carry a path or a value.
 */
const SUBCOMMANDS: Record<string, ReadonlySet<string>> = {
  git: new Set([
    "add",
    "branch",
    "checkout",
    "clone",
    "commit",
    "config",
    "diff",
    "fetch",
    "init",
    "log",
    "merge",
    "pull",
    "push",
    "rebase",
    "remote",
    "reset",
    "restore",
    "rev-parse",
    "show",
    "stash",
    "status",
    "switch",
    "tag",
    "worktree",
  ]),
  gh: new Set(["api", "auth", "issue", "pr", "release", "repo", "run", "workflow"]),
  pnpm: new Set([
    "add",
    "build",
    "check",
    "dev",
    "exec",
    "install",
    "lint",
    "run",
    "test",
    "typecheck",
  ]),
  npm: new Set(["add", "build", "ci", "exec", "install", "publish", "run", "test"]),
  yarn: new Set(["add", "build", "install", "run", "test"]),
  bun: new Set(["add", "build", "install", "run", "test"]),
  cargo: new Set(["add", "build", "check", "clippy", "fmt", "install", "run", "test"]),
  go: new Set(["build", "get", "install", "mod", "run", "test", "vet"]),
  make: new Set(["build", "check", "clean", "install", "test"]),
  mise: new Set(["exec", "install", "ls", "run", "use"]),
  uv: new Set(["add", "install", "pip", "run", "sync"]),
  docker: new Set(["build", "compose", "exec", "logs", "ps", "pull", "push", "run"]),
  kubectl: new Set(["apply", "delete", "describe", "exec", "get", "logs", "rollout"]),
  systemctl: new Set(["disable", "enable", "reload", "restart", "start", "status", "stop"]),
  brew: new Set(["install", "list", "search", "update", "upgrade"]),
  apt: new Set(["install", "remove", "search", "update", "upgrade"]),
  "apt-get": new Set(["install", "remove", "update", "upgrade"]),
}

const isProgram = (word: string) =>
  PROGRAM.test(word) && word.length <= 24 && !LONG_DIGITS.test(word) && !WRAPPERS.has(word)

/**
 * The program and, when it is known, the subcommand of a shell label, as text such as `git push`.
 * Null for a compound or substituted command, a wrapper, a program that is not a plain word, or
 * a label that is empty. The shape never includes anything after the subcommand.
 */
export function commandShapeOf(label: string): string | null {
  const text = label.trim()
  if (text === "" || COMPOUND.test(text)) {
    return null
  }
  const [program, subcommand] = text.split(/\s+/)
  if (program === undefined || !isProgram(program)) {
    return null
  }
  const known = Object.hasOwn(SUBCOMMANDS, program) ? SUBCOMMANDS[program] : undefined
  if (subcommand === undefined || known === undefined || !known.has(subcommand)) {
    return program
  }
  return `${program} ${subcommand}`
}
