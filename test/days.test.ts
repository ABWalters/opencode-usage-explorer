import { describe, expect, test } from "bun:test"
import { startOfDay } from "../src/model/dates.ts"
import { dayDetail, sliceDay } from "../src/model/day-slice.ts"
import { zoneOf } from "../src/model/zone.ts"
import { activeNear, daysOf, latestActive, weeksOf } from "../src/model/days.ts"
import type { Dataset, UnitInfo } from "../src/model/dataset.ts"
import { at, NOW, row } from "./fixtures.ts"

const unit = (over: Partial<UnitInfo>): UnitInfo => ({
  s: 0,
  id: "u",
  title: "",
  agent: "worker",
  depth: 1,
  parent: 0,
  created: 0,
  ...over,
})
const make = (units: Array<UnitInfo>, rows: Dataset["rows"]): Dataset => ({
  now: NOW,
  models: [{ key: "p/a", provider: "p", id: "a" }],
  sessions: [{ id: "root", title: "Root", tools: {}, compactions: 0 }],
  units: [unit({ id: "root", depth: 0, parent: -1 }), ...units],
  agentNames: ["build"],
  rows,
})

// Mon 2 Nov: root works. Tue 3 and Wed 4: nothing. Thu 5: subagent "late" starts 22:00 and runs
// through midnight to Fri 6 01:00; it was dispatched Thu 21:00. Fri 6: root works again.
const MIDNIGHT = at(10, 6, 0)
const ds = make(
  [unit({ id: "late", created: at(10, 5, 21) }), unit({ id: "idle", created: at(10, 5, 12) })],
  [
    row({ u: 0, t: at(10, 2, 10), e: at(10, 2, 11), input: 10, cost: 1 }),
    row({ u: 1, t: at(10, 5, 22), e: at(10, 5, 23), input: 20, cost: 2 }),
    row({ u: 1, t: at(10, 6, 0) + 600_000, e: at(10, 6, 1), input: 30, cost: 3 }),
    row({ u: 0, t: at(10, 6, 9), e: at(10, 6, 10), input: 40, cost: 4 }),
  ],
)

describe("daysOf in a viewer's zone", () => {
  // 10 Nov 03:00 UTC is still 9 Nov in Los Angeles (UTC-8), and 10 Nov in Berlin.
  const msg = make(
    [],
    [row({ t: Date.UTC(2026, 10, 10, 3), e: Date.UTC(2026, 10, 10, 4), input: 5 })],
  )
  test("a message lands on the viewer's day, not the server's", () => {
    const la = daysOf(msg, zoneOf("America/Los_Angeles"))
    expect(la.map((d) => d.start)).toEqual([Date.UTC(2026, 10, 9, 8)])
    expect(la[0]?.end).toBe(Date.UTC(2026, 10, 10, 8))
    expect(daysOf(msg, zoneOf("Europe/Berlin")).map((d) => d.start)).toEqual([
      Date.UTC(2026, 10, 9, 23),
    ])
  })
})

describe("daysOf", () => {
  const days = daysOf(ds)
  test("one day per calendar day from first to last message, empty ones included", () => {
    expect(days.map((d) => [new Date(d.start).getDate(), d.active, d.cost])).toEqual([
      [2, true, 1],
      [3, false, 0],
      [4, false, 0],
      [5, true, 2],
      [6, true, 7],
    ])
    expect(days.every((d) => d.end === startOfDay(d.start, 1))).toBe(true)
  })
  test("day totals add up to the session", () => {
    expect(days.reduce((n, d) => n + d.cost, 0)).toBe(10)
    expect(days.reduce((n, d) => n + d.messages, 0)).toBe(ds.rows.length)
  })
  test("the default selection is the latest active day", () => {
    expect(latestActive(days)?.start).toBe(startOfDay(MIDNIGHT))
  })
  test("arrows step over empty days to the nearest active one", () => {
    const wed = at(10, 4, 0)
    expect(activeNear(days, wed, -1)?.start).toBe(at(10, 2, 0))
    expect(activeNear(days, wed, 1)?.start).toBe(at(10, 5, 0))
    expect(activeNear(days, at(10, 6, 0), 1)).toBeUndefined()
    expect(activeNear(days, at(10, 2, 0), -1)).toBeUndefined()
  })
  test("weeks run Monday to Sunday", () => {
    expect(weeksOf(days).map((w) => w.length)).toEqual([5])
    const long = daysOf(make([], [row({ t: at(10, 1, 9) }), row({ t: at(10, 10, 9) })]))
    // Sun 1 Nov | Mon 2 – Sun 8 | Mon 9 – Tue 10
    expect(weeksOf(long).map((w) => w.length)).toEqual([1, 7, 2])
  })
})

describe("sliceDay", () => {
  test("a subagent spanning midnight shows on both days, clipped to each", () => {
    const thu = dayDetail(ds, at(10, 5, 0), MIDNIGHT)
    const fri = dayDetail(ds, MIDNIGHT, at(10, 7, 0))
    const lane = (d: typeof thu) => d.detail?.agents.find((a) => d.ds.units[a.unit]?.id === "late")
    expect([lane(thu)?.first, lane(thu)?.last]).toEqual([at(10, 5, 22), at(10, 5, 23)])
    expect([lane(fri)?.first, lane(fri)?.last]).toEqual([MIDNIGHT + 600_000, at(10, 6, 1)])
    expect(lane(thu)?.cost).toBe(2)
    expect(lane(fri)?.cost).toBe(3)
  })
  test("a message running past midnight ends at midnight and counts on its start day", () => {
    const night = make([], [row({ t: at(10, 5, 23), e: at(10, 6, 2), cost: 1 })])
    const thu = sliceDay(night, at(10, 5, 0), MIDNIGHT)
    expect(thu.rows.map((r) => r.e)).toEqual([MIDNIGHT])
    expect(sliceDay(night, MIDNIGHT, at(10, 7, 0)).rows).toHaveLength(0)
    expect(daysOf(night)).toHaveLength(1)
  })
  test("units keep their parents; other days' subagents drop out, dispatched ones stay", () => {
    const mon = sliceDay(ds, at(10, 2, 0), at(10, 3, 0))
    expect(mon.units.map((u) => u.id)).toEqual(["root"])
    const thu = sliceDay(ds, at(10, 5, 0), MIDNIGHT)
    expect(thu.units.map((u) => [u.id, u.parent])).toEqual([
      ["root", -1],
      ["late", 0],
      ["idle", 0],
    ])
    expect(thu.rows.map((r) => r.u)).toEqual([1])
  })
  test("a nested subagent pulls its parent into the day", () => {
    const nested = make(
      [unit({ id: "a", created: at(10, 2, 9) }), unit({ id: "b", depth: 2, parent: 1 })],
      [row({ u: 0, t: at(10, 2, 9) }), row({ u: 2, t: at(10, 3, 9) })],
    )
    const tue = sliceDay(nested, at(10, 3, 0), at(10, 4, 0))
    expect(tue.units.map((u) => [u.id, u.parent])).toEqual([
      ["root", -1],
      ["a", 0],
      ["b", 1],
    ])
    expect(tue.rows.map((r) => r.u)).toEqual([2])
  })
  test("an empty day has no detail", () => {
    expect(dayDetail(ds, at(10, 3, 0), at(10, 4, 0)).detail).toBeNull()
  })
})

describe("a single-day session", () => {
  const one = make([], [row({ t: at(10, 5, 9), e: at(10, 5, 10) }), row({ t: at(10, 5, 15) })])
  test("is one day, selected by default", () => {
    const days = daysOf(one)
    expect(days).toHaveLength(1)
    expect(latestActive(days)).toBe(days[0])
    expect(activeNear(days, days[0]?.start ?? 0, -1)).toBeUndefined()
  })
})
