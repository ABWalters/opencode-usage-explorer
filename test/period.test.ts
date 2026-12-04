import { describe, expect, test } from "bun:test"
import {
  canStepBack,
  canStepForward,
  DEFAULT_PERIOD,
  type Period,
  periodLabel,
  stepPeriod,
} from "../src/model/period.ts"
import { rangeFor } from "../src/model/range.ts"
import { NOW } from "./fixtures.ts"

// NOW is Tue 10 Nov 2026, 15:30 local time.
const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime()
const cal = (span: Period["span"], offset = 0): Period => ({ basis: "calendar", span, offset })
const text = (p: Period) => periodLabel(p, NOW).text

describe("default period", () => {
  test("is the rolling week", () => {
    expect(DEFAULT_PERIOD).toEqual({ basis: "relative", span: "week", offset: 0 })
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
    expect(text(cal("month"))).toBe("This month · 1 – 10 Nov")
  })
  test("a range inside one day collapses to that day", () => {
    const monday = new Date(2026, 10, 9, 9).getTime()
    expect(periodLabel(cal("week"), monday).text).toBe("This week · 9 Nov")
  })
})

describe("stepping", () => {
  test("rolling ranges do not step", () => {
    expect(canStepBack(DEFAULT_PERIOD)).toBe(false)
    expect(canStepForward(DEFAULT_PERIOD)).toBe(false)
    expect(stepPeriod(DEFAULT_PERIOD, -1)).toBe(DEFAULT_PERIOD)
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
    expect(text(cal("month", -1))).toBe("Last month · Oct 2026")
    expect(text(cal("month", -11))).toBe("11 months ago · Dec 2025")
  })
})

describe("calendar ranges back", () => {
  test("weeks run Monday to Sunday", () => {
    const r = rangeFor("calendar", "week", NOW, -1)
    expect(r.start).toBe(at(2026, 11, 2))
    expect(r.end).toBe(at(2026, 11, 9) - 1)
    expect(r.buckets.map((b) => b.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
  })
  test("months step across month and year ends", () => {
    const oct = rangeFor("calendar", "month", NOW, -1)
    expect([oct.start, oct.end]).toEqual([at(2026, 10, 1), at(2026, 11, 1) - 1])
    expect(oct.buckets).toHaveLength(31)
    const feb = rangeFor("calendar", "month", NOW, -9)
    expect([feb.start, feb.end]).toEqual([at(2026, 2, 1), at(2026, 3, 1) - 1])
    expect(feb.buckets).toHaveLength(28)
    expect(rangeFor("calendar", "month", NOW, -11).start).toBe(at(2025, 12, 1))
  })
  test("a past day has all 24 hours and ends before today", () => {
    const r = rangeFor("calendar", "day", NOW, -1)
    expect(r.bar).toBe("hour")
    expect(r.buckets).toHaveLength(24)
    expect(r.end).toBe(at(2026, 11, 10) - 1)
  })
  test("a rolling range ignores the offset", () => {
    expect(rangeFor("relative", "week", NOW, -3)).toEqual(rangeFor("relative", "week", NOW))
  })
})
