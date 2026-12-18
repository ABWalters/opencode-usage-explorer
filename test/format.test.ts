import { describe, expect, test } from "bun:test"
import { duration, elapsed, fmtMs, span } from "../src/model/duration.ts"
import { barShare, compact, money, niceMax } from "../src/model/format.ts"
import { DAY, HOUR, MINUTE, SECOND } from "../src/shared/time.ts"

describe("duration formats round first, then pick the unit", () => {
  test("span never prints 24h after a day count", () => {
    expect(span(DAY + 23.6 * HOUR)).toBe("2d")
    expect(span(2 * DAY + 23.6 * HOUR)).toBe("3d")
    expect(span(3 * DAY + 4 * HOUR)).toBe("3d 4h")
    expect(span(23 * HOUR + 59.7 * MINUTE)).toBe("1d")
    expect(span(2 * HOUR)).toBe("2h")
    expect(span(10 * SECOND)).toBe("<1m")
  })

  test("fmtMs moves to seconds, minutes and hours at the rounded value", () => {
    expect(fmtMs(18)).toBe("18ms")
    expect(fmtMs(999.6)).toBe("1.0s")
    expect(fmtMs(4300)).toBe("4.3s")
    expect(fmtMs(9960)).toBe("10s")
    expect(fmtMs(59_600)).toBe("1m 00s")
    expect(fmtMs(125_000)).toBe("2m 05s")
    expect(fmtMs(3_599_700)).toBe("1h 00m")
    expect(fmtMs(3 * HOUR + 12 * MINUTE)).toBe("3h 12m")
  })

  test("elapsed and duration keep their short forms", () => {
    expect(elapsed(42 * SECOND)).toBe("42s")
    expect(elapsed(59_600)).toBe("1m")
    expect(elapsed(HOUR + 5 * MINUTE)).toBe("1h 5m")
    expect(duration(0)).toBe("0m")
    expect(duration(65)).toBe("1h 5m")
  })
})

describe("compact and money round before choosing the unit", () => {
  test("compact", () => {
    expect(compact(999.6)).toBe("1K")
    expect(compact(999_600)).toBe("1.0M")
    expect(compact(999_950_000)).toBe("1.0B")
    expect(compact(12_345)).toBe("12K")
    expect(compact(4_250_000)).toBe("4.3M")
    expect(compact(123_000_000)).toBe("123M")
  })

  test("money", () => {
    expect(money(0)).toBe("$0")
    expect(money(9.996)).toBe("$10.0")
    expect(money(99.96)).toBe("$100")
    expect(money(999.6)).toBe("$1.0K")
    expect(money(9999.6)).toBe("$10K")
    expect(money(1234)).toBe("$1.2K")
    expect(money(12_345)).toBe("$12K")
    expect(money(4.5)).toBe("$4.50")
    expect(money(45.25)).toBe("$45.3")
    expect(money(456.7)).toBe("$457")
  })
})

describe("bar scale", () => {
  test("a bar is its share of the axis maximum, capped at the chart height", () => {
    expect(barShare(5, 10)).toBe(0.5)
    expect(barShare(10, 10)).toBe(1)
    expect(barShare(12, 10)).toBe(1)
    expect(barShare(-1, 10)).toBe(0)
    expect(barShare(3, 0)).toBe(0)
  })
  test("the axis maximum always holds the largest bar", () => {
    for (const total of [0.4, 1, 1.01, 7.3, 999, 1000, 4.3e9]) {
      expect(barShare(total, niceMax(total))).toBeLessThanOrEqual(1)
    }
  })
})
