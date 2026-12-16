import { describe, expect, test } from "bun:test"
import { rangeName } from "../src/gui/copy/period.ts"
import { rangeFor } from "../src/model/range.ts"
import { zoneOf } from "../src/model/zone.ts"
import { NOW } from "./fixtures.ts"

describe("rangeFor", () => {
  const cases = [
    ["relative", "month", "last 30 days", "day", 30, new Date(2026, 9, 12).getTime()],
    ["relative", "week", "last 7 days", "day", 7, new Date(2026, 10, 4).getTime()],
    ["relative", "day", "last 24 hours", "hour", 24, new Date(2026, 10, 9, 16).getTime()],
    ["calendar", "month", "this month", "day", 10, new Date(2026, 10, 1).getTime()],
    ["calendar", "week", "this week", "day", 2, new Date(2026, 10, 9).getTime()],
    ["calendar", "day", "today", "hour", 16, new Date(2026, 10, 10).getTime()],
  ] as const

  for (const [basis, span, name, bar, count, start] of cases) {
    test(`${basis} ${span}`, () => {
      const r = rangeFor(basis, span, NOW)
      expect(rangeName(r)).toBe(name)
      expect(r.bar).toBe(bar)
      expect(r.buckets).toHaveLength(count)
      expect(r.start).toBe(start)
      expect(r.end).toBe(NOW)
      // Bars are contiguous and the last one holds `now`.
      r.buckets.slice(1).forEach((b, i) => {
        expect(b.start).toBe((r.buckets[i] as { end: number }).end)
      })
      const last = r.buckets[r.buckets.length - 1] as { start: number; end: number }
      expect(NOW >= last.start && NOW < last.end).toBe(true)
    })
  }

  test("labels: weekday names for a week, month name on the 1st", () => {
    expect(rangeFor("calendar", "week", NOW).buckets.map((b) => b.label)).toEqual(["Mon", "Tue"])
    expect(rangeFor("calendar", "month", NOW).buckets[0]?.label).toBe("Nov")
    expect(rangeFor("relative", "day", NOW).buckets.at(-1)?.label).toBe("15")
  })
})

const utc = (y: number, m: number, d: number, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min)

test("local midnight in zones with whole and half-hour offsets", () => {
  expect(zoneOf("UTC").dayStart(utc(2026, 11, 10, 15, 30))).toBe(utc(2026, 11, 10))
  expect(zoneOf("America/New_York").dayStart(utc(2026, 11, 10, 3))).toBe(utc(2026, 11, 9, 5)) // 9 Nov 22:00 local, midnight is 05:00Z
  expect(zoneOf("Asia/Kolkata").dayStart(utc(2026, 10, 31, 19))).toBe(utc(2026, 10, 31, 18, 30))
})

test("on a day the clocks change, midnight keeps the offset it had at midnight", () => {
  const berlin = zoneOf("Europe/Berlin")
  expect(berlin.dayStart(utc(2026, 10, 25, 12))).toBe(utc(2026, 10, 24, 22)) // clocks went back at 03:00; midnight was still +2
  expect(berlin.dayStart(utc(2026, 3, 29, 12))).toBe(utc(2026, 3, 28, 23)) // clocks went forward at 02:00; midnight was +1
})

test("an invalid zone falls back to this machine's", () => {
  expect(zoneOf("Not/AZone").timeZone).toBe(zoneOf(undefined).timeZone)
})
