import { describe, expect, test } from "bun:test"
import { periodLabel } from "../src/gui/copy/period.ts"
import {
  backToNow,
  canStepBack,
  canStepForward,
  DEFAULT_PERIOD,
  stepPeriod,
} from "../src/model/period.ts"
import type { Period } from "../src/model/period.ts"
import { periodSpans } from "../src/model/period.ts"
import { rangeFor } from "../src/model/range.ts"
import { MAX_WINDOW_MS } from "../src/shared/time.ts"
import { NOW } from "./fixtures.ts"

// NOW is Tue 10 Nov 2026, 15:30 local time.
const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime()
const cal = (span: Period["span"], offset = 0): Period => ({ basis: "calendar", span, offset })
const text = (p: Period) => periodLabel(p, NOW).text

describe("default period", () => {
  test("reads as the last 7 days up to now", () => {
    expect(text(DEFAULT_PERIOD)).toBe("Last 7 days · 4 – 10 Nov")
  })
})

describe("rolling vs calendar labels", () => {
  test("rolling names count back from now; the day keeps clock times", () => {
    expect(text({ ...DEFAULT_PERIOD, span: "month" })).toBe("Last 30 days · 12 Oct – 10 Nov")
    expect(text({ ...DEFAULT_PERIOD, span: "day" })).toBe(
      "Last 24 hours · 9 Nov 16:00 – 10 Nov 15:30",
    )
  })
  test("calendar names are fixed to the period", () => {
    expect(text(cal("day"))).toBe("Today · 10 Nov")
    expect(text(cal("week"))).toBe("This week · 9 – 10 Nov")
  })
  test("a range inside one day collapses to that day", () => {
    const monday = new Date(2026, 10, 9, 9).getTime()
    expect(periodLabel(cal("week"), monday).text).toBe("This week · 9 Nov")
  })
})

describe("stepping", () => {
  test("a rolling range steps back by its own length and forward to now", () => {
    expect(canStepBack(DEFAULT_PERIOD)).toBe(true)
    expect(canStepForward(DEFAULT_PERIOD)).toBe(false)
    expect(stepPeriod(DEFAULT_PERIOD, 1)).toBe(DEFAULT_PERIOD)
    const back = stepPeriod(DEFAULT_PERIOD, -1)
    expect(back).toEqual({ basis: "relative", span: "week", offset: -1 })
    expect(stepPeriod(back, 1)).toEqual(DEFAULT_PERIOD)
    expect(backToNow(stepPeriod(back, -1))).toEqual(DEFAULT_PERIOD)
  })
  test("a stepped rolling label names its length, not 'last'", () => {
    expect(text({ basis: "relative", span: "week", offset: -1 })).toBe("7 days · 28 Oct – 3 Nov")
  })
  test("calendar steps back one span; forward is disabled at the current period", () => {
    const now = cal("week")
    expect(canStepBack(now)).toBe(true)
    expect(canStepForward(now)).toBe(false)
    expect(stepPeriod(now, 1)).toBe(now)
    const back = stepPeriod(now, -1)
    expect(back.offset).toBe(-1)
    expect(canStepForward(back)).toBe(true)
    expect(stepPeriod(back, 1)).toEqual(now)
    expect(stepPeriod(stepPeriod(back, -1), -1).offset).toBe(-3)
  })
  test("stepped labels", () => {
    expect(text(cal("week", -1))).toBe("Last week · 2 – 8 Nov")
    expect(text(cal("week", -2))).toBe("2 weeks ago · 26 Oct – 1 Nov")
    expect(text(cal("day", -1))).toBe("Yesterday · 9 Nov")
  })
})

describe("calendar ranges back", () => {
  test("weeks run Monday to Sunday", () => {
    const r = rangeFor("calendar", "week", NOW, -1)
    expect(r.start).toBe(at(2026, 11, 2))
    expect(r.end).toBe(at(2026, 11, 9) - 1)
    expect(r.buckets.map((b) => b.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
  })
  test("a past day has all 24 hours and ends before today", () => {
    const r = rangeFor("calendar", "day", NOW, -1)
    expect(r.bar).toBe("hour")
    expect(r.buckets).toHaveLength(24)
    expect(r.end).toBe(at(2026, 11, 10) - 1)
  })
  test("a rolling week back is the 7 days before, ending where the last one began", () => {
    const now = rangeFor("relative", "week", NOW)
    const back = rangeFor("relative", "week", NOW, -1)
    expect(back.buckets).toHaveLength(7)
    expect(back.end).toBe(now.start - 1)
  })
  test("a rolling day back is the 24 hours before; 30 days back stays within 30 days", () => {
    const now = rangeFor("relative", "day", NOW)
    const back = rangeFor("relative", "day", NOW, -1)
    expect(back.buckets).toHaveLength(24)
    expect(back.end).toBe(now.start - 1)
    const month = rangeFor("relative", "month", NOW, -1)
    expect(month.end).toBe(rangeFor("relative", "month", NOW).start - 1)
    expect(month.end - month.start).toBeLessThanOrEqual(MAX_WINDOW_MS)
  })
})

describe("no period is longer than 30 days", () => {
  test("the menu offers a calendar day and week, and a rolling day, week and 30 days", () => {
    expect(periodSpans("relative")).toEqual(["day", "week", "month"])
    expect(periodSpans("calendar")).toEqual(["day", "week"])
  })
  test("every offered range fits the limit, in any month, at any offset", () => {
    for (const month of [0, 2, 9, 10]) {
      const now = new Date(2026, month, 29, 23, 59).getTime()
      for (const basis of ["relative", "calendar"] as const) {
        for (const span of periodSpans(basis)) {
          for (const offset of [0, -1, -5]) {
            const r = rangeFor(basis, span, now, offset)
            expect(r.end - r.start).toBeLessThanOrEqual(MAX_WINDOW_MS)
          }
        }
      }
    }
  })
})
