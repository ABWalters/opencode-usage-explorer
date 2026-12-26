import { describe, expect, test } from "bun:test"
import { groupTotals } from "../src/model/buckets.ts"
import { modelIndexOf } from "../src/model/group.ts"
import { HOUR } from "../src/shared/time.ts"
import { rangeFor } from "../src/model/range.ts"
import {
  barIndex,
  dayAction,
  focusKeep,
  inBar,
  periodStats,
  pickDay,
  pickFocus,
  selectedBar,
  shareOf,
} from "../src/model/model-view.ts"
import { rowsIn } from "../src/model/rows.ts"
import { at, NOW, row } from "./fixtures.ts"

const week = rangeFor("calendar", "week", NOW)
const hours = rangeFor("calendar", "day", NOW)
const rows = [
  row({ t: at(10, 10, 9), m: 0, a: 0, input: 100, cost: 1 }),
  row({ t: at(10, 10, 9), m: 1, a: 1, output: 50, cost: 2 }),
  row({ t: at(10, 9, 23), m: 0, a: 1, cacheRead: 1000, cost: 3 }),
]

describe("focusKeep", () => {
  test("no focus keeps every row; a focus on the other kind keeps every row", () => {
    expect(rows.filter(focusKeep(null, "agent"))).toHaveLength(3)
    expect(rows.filter(focusKeep({ kind: "model", index: 1 }, "agent"))).toHaveLength(3)
  })
  test("a focus keeps only its own rows on its own kind", () => {
    expect(rows.filter(focusKeep({ kind: "agent", index: 1 }, "agent"))).toHaveLength(2)
    expect(rows.filter(focusKeep({ kind: "model", index: 1 }, "model"))).toHaveLength(1)
  })
})

describe("bars: day and hour buckets", () => {
  test("a row falls in the bar that contains its time", () => {
    for (const r of rowsIn(rows, week)) {
      const b = week.buckets[barIndex(week.buckets, r.t)]
      expect(b && r.t >= b.start && r.t < b.end).toBe(true)
    }
  })
  test("hour bars split a day into single hours", () => {
    const t = at(10, 10, 9)
    const i = barIndex(hours.buckets, t)
    expect(hours.buckets[i]?.start).toBe(t - (t % HOUR))
    expect(hours.buckets[i]?.end).toBe((hours.buckets[i]?.start ?? 0) + HOUR)
  })
  test("a time after the last bar lands in the last bar", () => {
    expect(barIndex(week.buckets, NOW + 10 * HOUR)).toBe(week.buckets.length - 1)
  })
  test("the selected day is found by its start, and an unknown start selects nothing", () => {
    const i = 1
    expect(selectedBar(week.buckets, week.buckets[i]?.start ?? 0)).toBe(i)
    expect(selectedBar(week.buckets, -1)).toBeNull()
    expect(selectedBar(week.buckets, null)).toBeNull()
  })
})

describe("selected-day totals", () => {
  test("a selected bar keeps only its rows, and its totals are that bar's", () => {
    const i = barIndex(week.buckets, at(10, 10, 9))
    const day = rowsIn(rows, week).filter(inBar(week.buckets, i))
    expect(day).toHaveLength(2)
    expect(groupTotals(day, 2, modelIndexOf).map((t) => t.tokens)).toEqual([100, 50])
  })
  test("no selected bar keeps every row", () => {
    expect(rowsIn(rows, week).filter(inBar(week.buckets, null))).toHaveLength(3)
  })
})

describe("shares and period stats", () => {
  test("a share is a fraction of its whole, and 0 with no whole", () => {
    expect(shareOf(25, 100)).toBe(0.25)
    expect(shareOf(5, 0)).toBe(0)
  })
  test("the average is over every bar and the peak is the first largest bar", () => {
    expect(periodStats([1, 5, 5, 2])).toEqual({ sum: 13, average: 3.25, peak: 1 })
    expect(periodStats([])).toEqual({ sum: 0, average: 0, peak: 0 })
  })
})

describe("clear rules", () => {
  test("a click picks a bar, or clears it when that bar is already picked", () => {
    expect(pickDay(null, 3)).toBe(3)
    expect(pickDay(3, 3)).toBeNull()
    expect(pickDay(3, 5)).toBe(5)
  })
  test("a click picks a row, or clears the focus when that row is already focused", () => {
    const agent1 = { kind: "agent" as const, index: 1 }
    expect(pickFocus(null, agent1)).toEqual(agent1)
    expect(pickFocus(agent1, agent1)).toBeNull()
    expect(pickFocus(agent1, { kind: "model", index: 1 })).toEqual({ kind: "model", index: 1 })
  })
  test("the hover card says what a click does", () => {
    expect(dayAction(null, 2)).toBe("only")
    expect(dayAction(2, 2)).toBe("whole")
    expect(dayAction(2, 4)).toBe("instead")
  })
})
