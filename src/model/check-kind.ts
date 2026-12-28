/**
 * The kind of check a shell command runs. A check is either a checker program run directly (`tsc`,
 * `oxlint`), or a runner's script or subcommand (`pnpm test`, `pnpm --filter api typecheck`,
 * `go test ./...`). A word that only happens to be `test` or `check` (`test -f x`, `grep test`,
 * `git status --check`) is not a check. Each part of a line joined by `&&`, `||`, `;` or `|` is
 * judged on its own, and the first part that runs a check decides.
 */

export type CheckKind = "typecheck" | "lint" | "format" | "test" | "build" | "check"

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
])

/** A word that sets an environment variable before the program: `CI=1 pnpm test`. */
const ENV_ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/

/** The command separators a line can join its parts with. */
const SEPARATORS = /&&|\|\||;|\|/

/** The check a shell command runs, or null when its first line runs none. */
export function checkKindOf(command: string): CheckKind | null {
  const line = command.split("\n")[0] ?? ""
  for (const part of line.split(SEPARATORS)) {
    const kind = kindOfPart(part)
    if (kind !== null) {
      return kind
    }
  }
  return null
}

/** The check one command (no separators) runs, from its program and its words. */
function kindOfPart(part: string): CheckKind | null {
  const words = part
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "" && !ENV_ASSIGN.test(word))
  const [program, ...rest] = words
  if (program === undefined) {
    return null
  }
  if (Object.hasOwn(CHECKER_KIND, program)) {
    return CHECKER_KIND[program] ?? null
  }
  if (!RUNNERS.has(program)) {
    return null
  }
  for (const word of rest) {
    if (!word.startsWith("-") && Object.hasOwn(SCRIPT_KIND, word)) {
      return SCRIPT_KIND[word] ?? null
    }
  }
  return null
}
