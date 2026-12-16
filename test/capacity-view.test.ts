import { describe, expect, test } from "bun:test"
import { overall, problem, unavailable } from "../src/model/capacity.ts"
import { problemText, unavailableText } from "../src/gui/copy/capacity.ts"
import type { ProviderCapacity } from "../src/wire/capacity.ts"
import { span } from "../src/model/duration.ts"
import { DAY, HOUR, MINUTE } from "../src/shared/time.ts"

describe("the ring's urgency", () => {
  const ok = (used: number): ProviderCapacity => ({
    id: "claude",
    state: "ok",
    windows: [{ kind: "5h", used, resetsAt: 1 }],
  })
  const out: ProviderCapacity = { id: "codex", state: "signed-out" }

  test.each([
    [[ok(30), ok(79)], false, "ok"],
    [[ok(30), ok(80)], false, "near"],
    [[ok(99), ok(100)], false, "reached"],
    [[ok(10), out], false, "ok"],
    [[out, out], false, "error"],
    [[ok(100)], true, "stale"],
  ] as const)("%j (stale %p) is %s", (providers, stale, tone) => {
    expect(overall([...providers], stale)).toBe(tone)
  })

  test("spans read as short countdowns", () => {
    expect(span(47 * MINUTE)).toBe("47m")
    expect(span(3 * HOUR + 12 * MINUTE)).toBe("3h 12m")
    expect(span(3 * DAY + 4 * HOUR)).toBe("3d 4h")
  })
})

describe("a provider with no limits", () => {
  test("a signed-out or unsupported sign-in is disabled, not an error", () => {
    expect(unavailable({ id: "codex", state: "signed-out" })).toEqual({ kind: "signed-out" })
    expect(unavailable({ id: "codex", state: "error", reason: "unsupported" })).toEqual({
      kind: "unsupported",
    })
    expect(unavailableText({ id: "codex", state: "signed-out" })).toEqual({
      short: "not signed in",
      text: "Not available: not signed in to Codex.",
    })
    expect(unavailableText({ id: "codex", state: "error", reason: "unsupported" })).toEqual({
      short: "not available",
      text: "Not available: Codex's sign-in method doesn't offer limits.",
    })
  })

  test("a read that can recover is not disabled", () => {
    expect(unavailable({ id: "claude", state: "error", reason: "expired" })).toBeUndefined()
    expect(unavailable({ id: "claude", state: "error", reason: "failed" })).toBeUndefined()
    expect(unavailable({ id: "claude", state: "ok", windows: [] })).toBeUndefined()
    expect(unavailableText({ id: "claude", state: "error", reason: "failed" })).toBeUndefined()
  })

  test("a failed read says why and whether to retry", () => {
    expect(problem({ id: "claude", state: "error", reason: "denied" })).toEqual({
      reason: "denied",
      retry: true,
    })
    expect(problem({ id: "codex", state: "error", reason: "unsupported" }).retry).toBe(false)
    expect(problemText({ id: "claude", state: "error", reason: "denied" })).toEqual({
      text: "Claude refused the limits request.",
      retry: true,
    })
  })
})
