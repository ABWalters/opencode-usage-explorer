import { describe, expect, test } from "bun:test"
import { agentColor } from "../src/gui/ui/model-color.ts"
import { bucketTotals, groupTotals } from "../src/model/buckets.ts"
import { agentOf, dayValues, modelOf, sessionBars } from "../src/model/group.ts"
import { rangeFor } from "../src/model/range.ts"
import { rowsIn } from "../src/model/rows.ts"
import { at, NOW, row } from "./fixtures.ts"

const rows = [
  row({ t: at(10, 10, 9), m: 0, a: 0, input: 100, cost: 1 }),
  row({ t: at(10, 10, 9), m: 1, a: 1, output: 50, cost: 2 }),
  row({ t: at(10, 9, 23), m: 0, a: 1, cacheRead: 1000, cost: 3 }),
  row({ t: at(9, 11, 12), m: 0, a: 0, input: 7 }), // before every range
  row({ t: NOW + 1, m: 0, a: 0, input: 9 }), // after now
]

describe("bucketTotals", () => {
  test("daily bars sum the metric per agent or per model", () => {
    const r = rangeFor("calendar", "week", NOW)
    const byAgent = bucketTotals(rows, r, "tokens", 2, agentOf)
    expect(byAgent.map((b) => b.total)).toEqual([1000, 150])
    expect(byAgent[1]?.parts).toEqual([100, 50])
    expect(bucketTotals(rows, r, "tokens", 2, modelOf)[0]?.parts).toEqual([1000, 0])
  })
  test("hourly bars and the cost metric", () => {
    const b = bucketTotals(rows, rangeFor("calendar", "day", NOW), "cost", 2, agentOf)
    expect(b).toHaveLength(16)
    expect(b[9]?.total).toBe(3)
  })
  test("rows are kept or dropped by range and filter", () => {
    const month = rangeFor("relative", "month", NOW)
    expect(rowsIn(rows, month)).toHaveLength(3)
    expect(rowsIn(rows, month, (r) => r.a === 1)).toHaveLength(2)
  })
})

describe("groupTotals", () => {
  const some = [
    row({
      t: at(10, 3),
      m: 0,
      a: 2,
      input: 1,
      output: 2,
      reasoning: 3,
      cacheRead: 4,
      cacheWrite: 5,
      cost: 1.5,
    }),
    row({ t: at(10, 3), m: 1, a: 2, input: 10 }),
  ]
  test("split input, output (with reasoning) and cache per group; empty groups drop", () => {
    const [a, b] = groupTotals(some, 3, agentOf)
    expect(a).toMatchObject({ group: 2, tokens: 25, input: 11, output: 5, cache: 9, cost: 1.5 })
    expect(b).toBeUndefined()
    expect(groupTotals(some, 2, modelOf).map((g) => g.group)).toEqual([0, 1])
  })
})

describe("sessionBars", () => {
  const bars = bucketTotals(rows, rangeFor("calendar", "week", NOW), "tokens", 1, () => 0)
  const days = [{ start: bars[1]?.start ?? 0, value: 40 }]
  test("a daily bar takes the selected session's day, the rest is the remainder", () => {
    const out = sessionBars(bars, days, 0.1, false)
    expect(out[1]?.parts).toEqual([40, 110])
    expect(out[0]?.parts).toEqual([0, 1000])
  })
  test("an hourly bar takes the session's share of the whole range", () => {
    const hourly = bucketTotals(rows, rangeFor("calendar", "day", NOW), "tokens", 1, () => 0)
    const bar = sessionBars(hourly, [], 0.5, true)[9]
    expect(bar?.parts).toEqual([(bar?.total ?? 0) / 2, (bar?.total ?? 0) / 2])
  })
  test("dayValues picks the metric", () => {
    const d = { start: 5, tokens: 7, cost: 2 } as never
    expect(dayValues([d], "cost")).toEqual([{ start: 5, value: 2 }])
  })
})

describe("agentColor", () => {
  test("the largest agents are the darkest; those past the ramp share its lightest step", () => {
    expect(agentColor(0)).toContain("84%")
    expect(agentColor(3)).toBe(agentColor(40))
    expect(agentColor(-1)).toBe(agentColor(0))
  })
})
