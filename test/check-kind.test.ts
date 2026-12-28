import { describe, expect, test } from "bun:test"
import { checkKindOf, checkOf } from "../src/model/check-kind.ts"

describe("check kind: the check a shell command runs, from its words", () => {
  // covers: events.check-kind
  test("the common check commands name their kind", () => {
    expect(checkKindOf("pnpm test")).toBe("test")
    expect(checkKindOf("bun test --filter api")).toBe("test")
    expect(checkKindOf("pnpm typecheck")).toBe("typecheck")
    expect(checkKindOf("pnpm exec tsc --noEmit")).toBe("typecheck")
    expect(checkKindOf("pnpm lint")).toBe("lint")
    expect(checkKindOf("pnpm format:check")).toBe("format")
    expect(checkKindOf("pnpm build")).toBe("build")
    expect(checkKindOf("pnpm check")).toBe("check")
  })

  test("flags and paths never make a check", () => {
    expect(checkKindOf("cat test.md")).toBeNull()
    expect(checkKindOf("git status --check")).toBeNull()
    expect(checkKindOf("ls test/")).toBeNull()
    expect(checkKindOf("git status\nls test/")).toBeNull()
  })

  test("the first matching word decides when a line names more than one check", () => {
    expect(checkKindOf("pnpm typecheck && pnpm lint")).toBe("typecheck")
    expect(checkKindOf("")).toBeNull()
  })

  // covers: events.check-kind
  test("mise tasks, suffixed scripts and path-prefixed checkers name their kind", () => {
    expect(checkKindOf("mise run test")).toBe("test")
    expect(checkKindOf("mise run specs:lint")).toBe("lint")
    expect(checkKindOf("mise r check:fast")).toBe("check")
    expect(checkKindOf("pnpm lint:boards")).toBe("lint")
    expect(checkKindOf("pnpm run check:owners")).toBe("check")
    expect(checkKindOf("pnpm test:e2e")).toBe("test")
    expect(checkKindOf("./node_modules/.bin/tsc --noEmit")).toBe("typecheck")
    expect(checkKindOf("node_modules/.bin/vitest run")).toBe("test")
    expect(checkKindOf("npx playwright test")).toBe("test")
    expect(checkKindOf("playwright test")).toBe("test")
    expect(checkKindOf("node --test test/")).toBe("test")
  })

  // covers: events.check-kind
  test("a wrapper is skipped, so the program it runs is judged", () => {
    expect(checkKindOf("timeout 600 pnpm test")).toBe("test")
    expect(checkKindOf("timeout -s KILL 600 pnpm typecheck")).toBe("typecheck")
    expect(checkKindOf("gtimeout 10m ./node_modules/.bin/oxlint .")).toBe("lint")
    expect(checkKindOf("nice -n 5 bun test")).toBe("test")
    expect(checkKindOf("CI=1 time -p pnpm test")).toBe("test")
    expect(checkKindOf("env -i pnpm build")).toBe("build")
    expect(checkKindOf("timeout 30 cat test.md")).toBeNull()
  })

  // covers: events.check-kind
  test("a check on a later line counts; a heredoc body is data and names no check", () => {
    expect(checkKindOf("cd api\npnpm test")).toBe("test")
    expect(checkKindOf("cat > notes.md <<'EOF'\npnpm test\ntsc\nEOF\ngit status")).toBeNull()
    expect(checkKindOf("cat > notes.md <<'EOF'\nline\nEOF\npnpm lint")).toBe("lint")
  })

  // covers: events.check-kind
  test("a probe for a checker runs nothing", () => {
    expect(checkKindOf("command -v tsc")).toBeNull()
    expect(checkKindOf("which tsc")).toBeNull()
  })

  // covers: events.check-kind
  test("the segment that runs the check is named, so a chain is labelled by it", () => {
    expect(checkOf("sed -n 1,5p a.md && pnpm test | tail -5")).toEqual({
      kind: "test",
      segment: "pnpm test",
      key: "pnpm test",
    })
    expect(checkOf("cd repo && timeout 600 bun test")?.segment).toBe("timeout 600 bun test")
    expect(checkOf("git diff")).toBeNull()
  })

  // covers: events.check-kind
  test("a check's key is its program and arguments, without wrappers or redirections", () => {
    expect(checkOf("CI=1 timeout 600 bun test --filter api 2>&1 | tail")?.key).toBe(
      "bun test --filter api",
    )
    expect(checkOf("CI=1 ./node_modules/.bin/tsc --noEmit")?.key).toBe("tsc --noEmit")
    expect(checkOf("pnpm test >out.txt")?.key).toBe("pnpm test")
  })
})
