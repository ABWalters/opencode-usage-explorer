import { describe, expect, test } from "bun:test"
import { rowsForRange } from "../src/gui/state/totals-model.ts"
import { bucketTotals } from "../src/model/buckets.ts"
import { rangeFor } from "../src/model/range.ts"
import { foldTotals } from "../src/server/totals.ts"
import type { Slice } from "../src/wire/totals.ts"

const slice = (t: number): Slice => ({
  m: 0,
  a: 0,
  t,
  input: 1,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  cost: 0,
})

describe("totals model range rows", () => {
  test("keeps the real partial first day bucket in the hero and chart across New York DST", () => {
    const previousTz = process.env.TZ
    process.env.TZ = "America/New_York"
    try {
      const now = Date.UTC(2026, 10, 21, 4, 30) // Nov 20, 23:30 EST
      const range = rangeFor("relative", "month", now)
      const rowTime = Date.UTC(2026, 9, 22, 4, 31) // Oct 22, 00:31 EDT
      const folded = foldTotals(
        {
          groups: [
            {
              q: Math.floor(rowTime / (15 * 60_000)),
              model: "openai/gpt",
              agent: "agent",
              input: 5,
              output: 0,
              reasoning: 0,
              cacheRead: 0,
              cacheWrite: 0,
              cost: 0,
            },
          ],
          sessions: [],
        },
        "America/New_York",
        "day",
      )
      const row = folded.rows[0]
      expect(range.start).toBe(Date.UTC(2026, 9, 22, 4, 30))
      expect(row?.t).toBe(Date.UTC(2026, 9, 22, 4))
      expect(row && row.t < range.start).toBe(true)
      expect(range.buckets[0]?.start).toBe(Date.UTC(2026, 9, 22, 4))
      expect(rowsForRange(folded.rows, range)).toEqual([row])
      expect(
        bucketTotals(folded.rows, range, "tokens", folded.models.length, (r) => r.m)[0]?.total,
      ).toBe(5)
    } finally {
      if (previousTz === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = previousTz
      }
    }
  })

  test("keeps the server's daily rows for the current month, stamped at local midnight", () => {
    const now = Date.UTC(2026, 10, 10, 15, 30)
    const range = rangeFor("calendar", "month", now)
    const earlier = slice(Date.UTC(2026, 10, 9))
    const today = slice(Date.UTC(2026, 10, 10))
    expect(rowsForRange([earlier, today], range)).toEqual([earlier, today])
    expect(bucketTotals([earlier, today], range, "tokens", 1, (r) => r.m).at(-1)?.total).toBe(1)
  })

  test("keeps the first partial hour the server reports in a half-hour zone", () => {
    const previousTz = process.env.TZ
    process.env.TZ = "Asia/Kolkata"
    try {
      const now = Date.UTC(2026, 10, 10, 5, 15) // Nov 10, 10:45 IST
      const range = rangeFor("relative", "day", now)
      // A quarter from 11:15 IST on Nov 9: the server stamps it at the 11:00 IST hour.
      const folded = foldTotals(
        {
          groups: [
            {
              q: Math.floor(Date.UTC(2026, 10, 9, 5, 45) / (15 * 60_000)),
              model: "openai/gpt",
              agent: "agent",
              input: 5,
              output: 0,
              reasoning: 0,
              cacheRead: 0,
              cacheWrite: 0,
              cost: 0,
            },
          ],
          sessions: [],
        },
        "Asia/Kolkata",
        "hour",
      )
      expect(folded.rows.map((r) => r.t)).toEqual([Date.UTC(2026, 10, 9, 5, 30)])
      expect(range.buckets[0]?.start).toBe(Date.UTC(2026, 10, 9, 5, 30))
      expect(rowsForRange(folded.rows, range)).toEqual(folded.rows)
      expect(
        bucketTotals(folded.rows, range, "tokens", folded.models.length, (r) => r.m)[0]?.total,
      ).toBe(5)
    } finally {
      if (previousTz === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = previousTz
      }
    }
  })
})
