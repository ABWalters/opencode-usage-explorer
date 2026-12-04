import { describe, expect, test } from "bun:test"
import { toneOf } from "../src/model/capacity.ts"
import { arcShare, describeRing, hasArc, readingOf, staleNote } from "../src/model/ring.ts"
import type { ProviderCapacity } from "../src/types.ts"

const ok = (used: number, id: "claude" | "codex" = "claude"): ProviderCapacity => ({
  id,
  state: "ok",
  windows: [{ kind: "5h", used, resetsAt: 1 }],
})

describe("the meter's tone, shared with the ring", () => {
  test.each([
    [0, "ok"],
    [79, "ok"],
    [79.9, "ok"],
    [80, "near"],
    [99.5, "near"],
    [100, "reached"],
  ] as const)("a window at %p%% is %s", (used, tone) => {
    expect(toneOf(used)).toBe(tone)
  })
})

describe("the stale note", () => {
  test("names the failed refresh and the local time of the last good read", () => {
    expect(staleNote(new Date(2026, 11, 8, 9, 5).getTime())).toBe(
      "Couldn't refresh · last updated 09:05",
    )
    expect(staleNote(new Date(2026, 11, 8, 0, 0).getTime())).toBe(
      "Couldn't refresh · last updated 00:00",
    )
    expect(staleNote(new Date(2026, 11, 8, 23, 59).getTime())).toBe(
      "Couldn't refresh · last updated 23:59",
    )
  })

  test("omits the time when there was no good read", () => {
    expect(staleNote(undefined)).toBe("Couldn't refresh")
  })
})

describe("the ring's tone and share", () => {
  test.each([
    [79, "ok"],
    [80, "near"],
    [99, "near"],
    [100, "reached"],
  ] as const)("a tightest window at %d%% is %s", (used, tone) => {
    expect(readingOf([ok(used)], false)).toEqual({ tone, used })
  })

  test("reached when any provider's tightest window is at 100%", () => {
    const r = readingOf([ok(20), ok(100, "codex")], false)
    expect(r.tone).toBe("reached")
    expect(r.used).toBe(100)
  })

  test("the tightest window across providers is the one shown", () => {
    expect(readingOf([ok(30), ok(72, "codex")], false)).toEqual({ tone: "ok", used: 72 })
  })

  test("old data is stale, whatever it says", () => {
    expect(readingOf([ok(100)], true).tone).toBe("stale")
  })

  test("nothing readable is an error, with no share", () => {
    const out: ProviderCapacity = { id: "codex", state: "signed-out" }
    expect(readingOf([out, out], false)).toEqual({ tone: "error", used: undefined })
  })

  test("loading until the providers have been read", () => {
    expect(readingOf(undefined, false)).toEqual({ tone: "loading" })
  })

  test("only readable tones draw an arc, capped at the whole ring", () => {
    expect(hasArc({ tone: "ok", used: 0 })).toBe(false)
    expect(hasArc({ tone: "near", used: 85 })).toBe(true)
    expect(hasArc({ tone: "stale", used: 85 })).toBe(false)
    expect(arcShare({ tone: "reached", used: 140 })).toBe(100)
  })
})

describe("the ring's accessible name", () => {
  test("says what the ring means", () => {
    expect(describeRing({ tone: "loading" })).toBe("Plan limits, loading")
    expect(describeRing({ tone: "stale", used: 40 })).toBe("Plan limits, refresh failed")
    expect(describeRing({ tone: "error" })).toBe("Plan limits, unavailable")
    expect(describeRing({ tone: "reached", used: 100 })).toBe("Plan limits, limit reached")
    expect(describeRing({ tone: "near", used: 81.4 })).toBe(
      "Plan limits, 81% used in the tightest window",
    )
  })
})
