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
      if (previousTz === undefined) delete process.env.TZ
      else process.env.TZ = previousTz
    }
  })
})
