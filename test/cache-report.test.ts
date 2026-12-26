import { describe, expect, test } from "bun:test"
import { sortGroups, totalsOf } from "../src/model/cache-report.ts"
import type { CacheSums } from "../src/model/cache-report.ts"

const sums = (over: Partial<CacheSums>): CacheSums => ({
  key: "anthropic/opus",
  approximate: false,
  requests: 10,
  prompt: 100_000,
  cacheRead: 90_000,
  cacheWrite: 10_000,
  misses: 0,
  resent: 0,
  promptChangedMisses: 0,
  promptChangedResent: 0,
  idleMisses: 0,
  idleResent: 0,
  unexplainedMisses: 0,
  unexplainedResent: 0,
  ...over,
})

describe("cache report", () => {
  // covers: cache.report-hit-rate
  test("hit rate is cache read over the whole prompt", () => {
    expect(totalsOf(sums({})).hitRate).toBeCloseTo(0.9)
  })

  // covers: cache.report-no-cache-data
  test("a group with no cache data has no hit rate, not 0%", () => {
    expect(totalsOf(sums({ cacheRead: 0, cacheWrite: 0 })).hitRate).toBeNull()
  })

  // covers: cache.report-hit-rate
  test("a group that only wrote cache has a real 0%", () => {
    expect(totalsOf(sums({ cacheRead: 0, cacheWrite: 5000 })).hitRate).toBe(0)
  })

  // covers: cache.report-reasons
  test("misses and re-sent tokens are split by reason", () => {
    const total = totalsOf(
      sums({
        misses: 3,
        resent: 60,
        idleMisses: 1,
        idleResent: 10,
        promptChangedMisses: 1,
        promptChangedResent: 20,
        unexplainedMisses: 1,
        unexplainedResent: 30,
      }),
    )
    expect(total.reasons).toEqual({
      "prompt-changed": { misses: 1, resentTokens: 20 },
      idle: { misses: 1, resentTokens: 10 },
      unexplained: { misses: 1, resentTokens: 30 },
    })
  })

  // covers: cache.report-order
  test("groups lead with re-sent tokens, then the key", () => {
    const { groups, rows, truncated } = sortGroups(
      [sums({ key: "b", resent: 5 }), sums({ key: "a", resent: 5 }), sums({ key: "c", resent: 9 })],
      10,
    )
    expect(groups.map((group) => group.key)).toEqual(["c", "a", "b"])
    expect(rows).toBe(3)
    expect(truncated).toBe(false)
  })

  // covers: cache.report-limit
  test("rows past the limit are cut and the cut is reported", () => {
    const { groups, rows, truncated } = sortGroups(
      [sums({ key: "a", resent: 3 }), sums({ key: "b", resent: 2 }), sums({ key: "c", resent: 1 })],
      2,
    )
    expect(groups.map((group) => group.key)).toEqual(["a", "b"])
    expect(rows).toBe(3)
    expect(truncated).toBe(true)
  })
})
