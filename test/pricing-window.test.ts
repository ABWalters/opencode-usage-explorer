import { describe, expect, test } from "bun:test"
import { rangeFor, rangeForPeriod } from "../src/model/range.ts"
import { retainedPricingWindow } from "../src/model/pricing-window.ts"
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

describe("retained API pricing window", () => {
  test("intersects the selected day with retained buckets, including DST day length", () => {
    const previousTz = process.env.TZ
    process.env.TZ = "America/New_York"
    try {
      const now = Date.UTC(2026, 10, 9, 17)
      const range = rangeFor("relative", "month", now)
      const retained = range.buckets.slice(-3)
      const rows = [slice(retained[0].start), slice(retained[2].start)]
      const dropped = retained[0].start - 86_400_000
      expect(retainedPricingWindow(range, rows, retained[1].start)).toEqual({
        from: retained[1].start,
        to: retained[1].end - 1,
      })
      expect(retainedPricingWindow(range, rows, dropped)).toBeUndefined()
      expect(retainedPricingWindow(range, [], null)).toBeUndefined()
    } finally {
      if (previousTz === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = previousTz
      }
    }
  })

  test("keeps an exact custom picker range, not its hour or day buckets", () => {
    const now = Date.UTC(2026, 11, 26, 12)
    const start = Date.UTC(2026, 11, 20, 9, 30)
    const end = Date.UTC(2026, 11, 20, 15, 45)
    const range = rangeForPeriod({ basis: "custom", span: "custom", offset: 0, start, end }, now)
    const rows = [slice(Date.UTC(2026, 11, 20, 9)), slice(Date.UTC(2026, 11, 20, 15))]
    expect(retainedPricingWindow(range, rows, null)).toEqual({ from: start, to: end - 1 })
    expect(retainedPricingWindow(range, rows, Date.UTC(2026, 11, 20, 9))).toEqual({
      from: start,
      to: Date.UTC(2026, 11, 20, 9, 59, 59, 999),
    })
  })
})
