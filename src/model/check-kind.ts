/**
 * The kind of check a shell command runs, judged from the words of its first line. A word that is
 * a flag (`-r`, `--check`) or a path (`test/x.ts`) never matches, so `cat test.md` is not a test.
 * When a line names more than one check, the first word that matches decides.
 */

export type CheckKind = "typecheck" | "lint" | "format" | "test" | "build" | "check"

/** The words that name a check, and the kind each one names. */
const KIND_OF_WORD: Record<string, CheckKind> = {
  typecheck: "typecheck",
  tsc: "typecheck",
  tsgo: "typecheck",
  mypy: "typecheck",
  pyright: "typecheck",
  "svelte-check": "typecheck",
  lint: "lint",
  oxlint: "lint",
  eslint: "lint",
  ruff: "lint",
  clippy: "lint",
  shellcheck: "lint",
  format: "format",
  "format:check": "format",
  oxfmt: "format",
  prettier: "format",
  biome: "format",
  test: "test",
  vitest: "test",
  jest: "test",
  pytest: "test",
  mocha: "test",
  build: "build",
  check: "check",
}

/** The check a shell command runs, or null when its first line runs none. */
export function checkKindOf(command: string): CheckKind | null {
  const line = command.split("\n")[0] ?? ""
  for (const word of line.split(/\s+/)) {
    if (word === "" || word.startsWith("-")) {
      continue
    }
    const kind = Object.hasOwn(KIND_OF_WORD, word) ? KIND_OF_WORD[word] : undefined
    if (kind !== undefined) {
      return kind
    }
  }
  return null
}
