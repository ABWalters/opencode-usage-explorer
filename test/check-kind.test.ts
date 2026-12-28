import { describe, expect, test } from "bun:test"
import { checkKindOf } from "../src/model/check-kind.ts"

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

  test("flags and paths never make a check; a word on a later line does not count", () => {
    expect(checkKindOf("cat test.md")).toBeNull()
    expect(checkKindOf("git status --check")).toBeNull()
    expect(checkKindOf("ls test/")).toBeNull()
    expect(checkKindOf("git status\npnpm test")).toBeNull()
  })

  test("the first matching word decides when a line names more than one check", () => {
    expect(checkKindOf("pnpm typecheck && pnpm lint")).toBe("typecheck")
    expect(checkKindOf("")).toBeNull()
  })
})
