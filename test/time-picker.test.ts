import { describe, expect, test } from "bun:test"
import type { CustomPeriod, DurationPeriod } from "../src/model/period.ts"
import { canStepForward, periodDates, samePeriod, stepPeriod } from "../src/model/period.ts"
import { customRangeProblem, rangeBoundsForPeriod, rangeForPeriod } from "../src/model/range.ts"
import { MAX_WINDOW_MS } from "../src/shared/time.ts"
import { localTimeChoices } from "../src/model/zone.ts"

// covers: usage.time-picker-periods, usage.time-picker-step, usage.time-picker-custom-range,
// usage.time-picker-wire-bounds, usage.time-picker-chart-granularity, usage.time-picker-wall-time,
// usage.time-picker-validation, usage.time-picker-invalid-draft

const duration = (hours: DurationPeriod["hours"], offset = 0): DurationPeriod => ({
  basis: "duration",
  span: "hour",
  hours,
  offset,
})

const custom = (start: number, end: number): CustomPeriod => ({
  basis: "custom",
  span: "custom",
  offset: 0,
  start,
  end,
})

describe("elapsed rolling periods", () => {
  test("short windows use exact elapsed duration and end at the captured clock", () => {
    const now = Date.parse("2026-11-10T15:30:45.123Z")
    const range = rangeForPeriod(duration(3), now)
    expect(range.start).toBe(now - 3 * 60 * 60_000)
    expect(range.end).toBe(now)
    expect(range.bar).toBe("hour")
  })

  test("stepping back fixes one duration and stepping forward restores rolling", () => {
    const now = Date.parse("2026-11-10T15:30:00Z")
    const back = stepPeriod(duration(3), -1, now)
    expect(back).toEqual({ ...duration(3, -1), fixedEnd: now - 3 * 60 * 60_000 })
    expect(rangeForPeriod(back, now)).toEqual(
      expect.objectContaining({
        start: now - 6 * 60 * 60_000,
        end: now - 3 * 60 * 60_000 - 1,
      }),
    )
    expect(canStepForward(back, now)).toBe(true)
    const later = now + 60_000
    expect(rangeForPeriod(back, later).start).toBe(now - 6 * 60 * 60_000)
    expect(rangeForPeriod(back, later).end).toBe(now - 3 * 60 * 60_000 - 1)
    expect(samePeriod(stepPeriod(back, 1, later), duration(3))).toBe(true)
  })

  test("request bounds do not construct chart buckets", () => {
    const now = Date.parse("2026-11-10T15:30:00Z")
    const bounds = rangeBoundsForPeriod(duration(12), now)
    expect(bounds).toEqual({
      start: now - 12 * 60 * 60_000,
      end: now,
      bar: "hour",
    })
    expect("buckets" in bounds).toBe(false)
  })

  test("custom request bounds convert the excluded end to the wire's inclusive end", () => {
    const start = Date.parse("2026-11-01T08:30:00Z")
    const end = Date.parse("2026-11-01T11:00:00Z")
    expect(rangeBoundsForPeriod(custom(start, end), end)).toEqual({
      start,
      end: end - 1,
      bar: "hour",
    })
  })
})

describe("custom half-open ranges", () => {
  test("a custom range unlocks its next interval at the exact elapsed threshold", () => {
    const start = Date.parse("2026-12-10T09:00:00Z")
    const end = Date.parse("2026-12-10T12:00:00Z")
    const period = custom(start, end)
    const nextAt = end + (end - start)
    expect(canStepForward(period, nextAt - 1)).toBe(false)
    expect(canStepForward(period, nextAt)).toBe(true)
    expect(stepPeriod(period, 1, nextAt)).toEqual(custom(end, nextAt))
    expect(canStepForward(custom(end, nextAt), nextAt)).toBe(false)
  })

  test("uses inclusive wire end and retains partial hourly edge buckets", () => {
    const start = Date.parse("2026-11-10T10:15:00Z")
    const end = Date.parse("2026-11-10T11:45:00Z")
    const range = rangeForPeriod(custom(start, end), end + 1000)
    expect(range.start).toBe(start)
    expect(range.end).toBe(end - 1)
    expect(range.bar).toBe("hour")
    expect(range.buckets.map(({ start: at }) => at)).toEqual([
      Date.parse("2026-11-10T10:00:00Z"),
      Date.parse("2026-11-10T11:00:00Z"),
    ])
  })

  test("checks the exclusive span before the inclusive wire conversion", () => {
    const now = Date.parse("2026-11-10T15:30:00Z")
    expect(customRangeProblem(now - MAX_WINDOW_MS, now, now)).toBeUndefined()
    expect(customRangeProblem(now - MAX_WINDOW_MS - 1, now, now)).toContain("30 days")
    expect(customRangeProblem(null, now, now)).toContain("start")
    expect(customRangeProblem(now, null, now)).toContain("end")
    expect(customRangeProblem(now, now, now)).toContain("later")
    expect(customRangeProblem(now - 60_000, now + 1, now)).toBeUndefined()
    expect(customRangeProblem(now - 60_000, now + 2, now)).toContain("future")
  })

  test("uses daily bars for a custom range longer than one day", () => {
    const start = Date.parse("2026-11-01T10:15:00Z")
    const end = Date.parse("2026-11-03T11:45:00Z")
    expect(rangeForPeriod(custom(start, end), end).bar).toBe("day")
  })

  test("shows exact copied endpoint milliseconds in the summary", () => {
    const start = Date.parse("2026-11-01T10:15:00.125Z")
    const end = Date.parse("2026-11-01T11:45:00.875Z")
    expect(periodDates(custom(start, end), end)).toContain("10:15:00.125")
    expect(periodDates(custom(start, end), end)).toContain("11:45:00.875")
  })
})

describe("local quarter-hour choices", () => {
  test("omits a spring-forward gap", () => {
    const choices = localTimeChoices("2026-03-08", "America/Los_Angeles")
    expect(choices.some((choice) => choice.time === "02:00")).toBe(false)
    expect(choices.some((choice) => choice.time === "02:45")).toBe(false)
    expect(choices.some((choice) => choice.time === "03:00")).toBe(true)
  })

  test("keeps both fall-back instants and labels their offsets", () => {
    const repeated = localTimeChoices("2026-11-01", "America/Los_Angeles").filter(
      (choice) => choice.time === "01:15",
    )
    expect(repeated).toHaveLength(2)
    expect(new Set(repeated.map((choice) => choice.offset)).size).toBe(2)
    expect(repeated.map((choice) => choice.label)).toEqual([
      "01:15 · UTC−07:00",
      "01:15 · UTC−08:00",
    ])
  })
})
