import { describe, expect, test } from "bun:test"
import { labelEvery, LABEL_WIDTH } from "../src/model/day-labels.ts"

describe("labelEvery", () => {
  test("every bar gets a label when each has room for one", () => {
    // 7 week days at 800 px: each bar is about 100 px wide.
    expect(labelEvery(7, 800, 6)).toBe(1)
  })

  test("a 30-day strip at the narrow 420 px panel shows every second label", () => {
    // Each bar is about 8 px wide, so one label in two has room.
    expect(labelEvery(30, 420, 6)).toBe(2)
  })

  test("a 30-day strip at a wide panel shows every label", () => {
    expect(labelEvery(30, 800, 6)).toBe(1)
  })

  test("a strip too narrow for even two labels steps further", () => {
    expect(labelEvery(30, 120, 6)).toBeGreaterThan(2)
  })

  test("the step is the fewest bars that leave room for one label", () => {
    const bars = 30
    const width = 420
    const gap = 6
    const every = labelEvery(bars, width, gap)
    const pitch = (width + gap) / bars
    expect(every * pitch).toBeGreaterThanOrEqual(LABEL_WIDTH)
    expect((every - 1) * pitch).toBeLessThan(LABEL_WIDTH)
  })

  test("one bar, or no measured width yet, shows every label", () => {
    expect(labelEvery(1, 420, 6)).toBe(1)
    expect(labelEvery(30, 0, 6)).toBe(1)
  })
})
