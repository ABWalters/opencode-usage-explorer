import { describe, expect, test } from "bun:test"
import {
  newPhases,
  percentile,
  requestLine,
  runLine,
  summarize,
  timed,
} from "../src/server/rollup/profile.ts"

describe("percentile is nearest-rank", () => {
  test("p95 of 1..20 is 19", () => {
    expect(
      percentile(
        Array.from({ length: 20 }, (_, i) => i + 1),
        0.95,
      ),
    ).toBe(19)
  })
  test("p95 of three samples is the largest", () => {
    expect(percentile([10, 30, 20], 0.95)).toBe(30)
  })
  test("no samples give 0", () => {
    expect(percentile([], 0.95)).toBe(0)
  })
})

describe("a run's summary", () => {
  const samples = [
    { ms: 50, messages: 3 },
    { ms: 320, messages: 9 },
    { ms: 300, messages: 1 },
    { ms: 150, messages: 4 },
  ]
  test("totals, max, p95 and cold slices", () => {
    expect(summarize(samples)).toEqual({
      slices: 4,
      messages: 17,
      totalMs: 820,
      maxMs: 320,
      p95Ms: 320,
      // Over 300 ms only: exactly 300 is not cold.
      cold: 1,
    })
  })
  test("an empty run is all zeros", () => {
    expect(summarize([])).toEqual({
      slices: 0,
      messages: 0,
      totalMs: 0,
      maxMs: 0,
      p95Ms: 0,
      cold: 0,
    })
  })
  test("the info line names every field", () => {
    const line = runLine(summarize(samples))
    expect(line).toContain("slices=4")
    expect(line).toContain("messages=17")
    expect(line).toContain("max=320 ms")
    expect(line).toContain("cold(>300 ms)=1")
  })
})

describe("request phases", () => {
  test("timed adds to its phase and passes the value through", () => {
    const p = newPhases()
    expect(timed(p, "live", () => 7)).toBe(7)
    expect(p.live).toBeGreaterThanOrEqual(0)
    expect(p.sync).toBe(0)
    expect(timed(undefined, "rolled", () => "x")).toBe("x")
  })
  test("assembly is the call's time left after the phases", () => {
    const line = requestLine("totals", 100, { sync: 10, rolled: 20, live: 30 })
    expect(line).toContain("= live 30.0 + rolled 20.0 + sync 10.0 + assembly 40.0")
  })
})
