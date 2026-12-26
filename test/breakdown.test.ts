import { describe, expect, test } from "bun:test"
import {
  breakdownShown,
  breakdownTables,
  dayFigures,
  dayItemised,
  onSessionDay,
  shareIn,
  sumSlices,
  totalOf,
  wholeLineShown,
} from "../src/model/breakdown.ts"
import type { Day } from "../src/wire/session.ts"
import type { Slice, Totals } from "../src/wire/totals.ts"
import { modelCostRows, modelCostTotal, rankModelCost } from "../src/model/model-cost.ts"

const DAY_1 = Date.UTC(2026, 11, 14)
const DAY_2 = DAY_1 + 86_400_000

const slice = (over: Partial<Slice>): Slice => ({
  m: 0,
  a: 0,
  t: DAY_1,
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  cost: 0,
  ...over,
})

/** A session on two days: opus (model 0) by build (agent 0) on day 1 and explore (1) on day 2. */
const rows: Array<Slice> = [
  slice({ m: 0, a: 0, t: DAY_1, input: 100, cost: 1 }),
  slice({ m: 1, a: 0, t: DAY_1, output: 50, cost: 2 }),
  slice({ m: 0, a: 1, t: DAY_2, cacheRead: 1000, cost: 3 }),
]
const sizes = { models: 2, agents: 2 }
const all = onSessionDay(null)

const totals = (models: number, agents: number) =>
  ({
    models: Array.from({ length: models }, (_, i) => ({
      key: `p/m${i}`,
      provider: "p",
      id: `m${i}`,
    })),
    agents: Array.from({ length: agents }, (_, i) => ({ name: `a${i}`, sessions: 1 })),
    rows: [],
  }) as unknown as Totals

describe("breakdownShown", () => {
  test("hidden when the session used one model and one agent", () => {
    expect(breakdownShown(totals(1, 1))).toBe(false)
  })
  test("shown for two models, or for two agents", () => {
    expect(breakdownShown(totals(2, 1))).toBe(true)
    expect(breakdownShown(totals(1, 2))).toBe(true)
  })
})

describe("the selected day", () => {
  test("no day keeps every row; a day keeps only its own rows", () => {
    expect(rows.filter(all)).toHaveLength(3)
    expect(rows.filter(onSessionDay(DAY_2))).toEqual([rows[2]])
    expect(rows.filter(onSessionDay(DAY_1 + 1))).toHaveLength(0)
  })
  test("the whole-session line shows only for a day of a session that spans several days", () => {
    expect(wholeLineShown(DAY_1, 2)).toBe(true)
    expect(wholeLineShown(DAY_1, 1)).toBe(false)
    expect(wholeLineShown(null, 2)).toBe(false)
  })
  test("the header's figures add up the day's tokens and cost", () => {
    expect(sumSlices(rows.filter(onSessionDay(DAY_1)))).toEqual({ tokens: 150, cost: 3 })
    expect(sumSlices(rows)).toEqual({ tokens: 1150, cost: 6 })
  })
  test("the header reads a day's figures from the session's days, even when slices lack it", () => {
    // Bounds dropped day 1 from the slices, but the day list still records it.
    const lateRows = rows.filter(onSessionDay(DAY_2))
    const days = [
      { start: DAY_1, cost: 3, tokens: 150 },
      { start: DAY_2, cost: 3, tokens: 1000 },
    ] as unknown as Array<Day>
    expect(dayFigures(days, DAY_1)).toEqual({ tokens: 150, cost: 3 })
    expect(dayFigures(days, DAY_1 + 1)).toEqual({ tokens: 0, cost: 0 })
    expect(dayItemised(lateRows, DAY_1)).toBe(false)
    expect(dayItemised(lateRows, DAY_2)).toBe(true)
  })
})

describe("breakdownTables", () => {
  test("keeps recorded spend from zero-token groups in scoped totals and ranking", () => {
    const scopedRows = [
      slice({ m: 0, a: 0, t: DAY_1, cost: 1.5 }),
      slice({ m: 1, a: 1, t: DAY_1, input: 10, cost: 2 }),
      slice({ m: 2, a: 0, t: DAY_2 }),
    ]
    const t = breakdownTables(
      scopedRows,
      { models: 3, agents: 2 },
      null,
      "cost",
      onSessionDay(DAY_1),
    )
    const ranked = rankModelCost(
      modelCostRows(t.modelTable, ["p/zero-token", "p/regular", "p/empty"], undefined, false),
    )

    expect(t.modelTable.map((x) => x.group)).toEqual([1, 0])
    expect(t.agentTable.map((x) => x.group)).toEqual([1, 0])
    expect(t.modelSum.cost).toBe(3.5)
    expect(t.agentSum.cost).toBe(3.5)
    expect(totalOf(scopedRows.filter(onSessionDay(DAY_1)), "cost")).toBe(3.5)
    expect(ranked.map((item) => item.amount)).toEqual([2, 1.5])
    expect(modelCostTotal(ranked)).toBe(3.5)
  })

  test("the whole session: the tables add up to the session's total", () => {
    const t = breakdownTables(rows, sizes, null, "cost", all)
    expect(t.modelSum.cost).toBe(totalOf(rows, "cost"))
    expect(t.agentSum.cost).toBe(totalOf(rows, "cost"))
    expect(t.modelTable.map((x) => x.group)).toEqual([0, 1])
  })
  test("a selected day narrows both tables to that day", () => {
    const t = breakdownTables(rows, sizes, null, "cost", onSessionDay(DAY_2))
    expect(t.modelSum.cost).toBe(3)
    expect(t.agentTable.map((x) => x.group)).toEqual([1])
  })
  test("a focus on an agent narrows the model table, not its own table", () => {
    const t = breakdownTables(rows, sizes, { kind: "agent", index: 1 }, "cost", all)
    expect(t.modelTable.map((x) => x.group)).toEqual([0])
    expect(t.agentTable.map((x) => x.group)).toEqual([0, 1])
  })
  test("a focus on a model narrows the agent table, not its own table", () => {
    const t = breakdownTables(rows, sizes, { kind: "model", index: 1 }, "cost", all)
    expect(t.agentTable.map((x) => x.group)).toEqual([0])
    expect(t.modelTable.map((x) => x.group)).toEqual([0, 1])
  })
  test("rows sort by the metric, largest first", () => {
    const t = breakdownTables(rows, sizes, null, "tokens", all)
    expect(t.modelTable[0]?.group).toBe(0)
  })
})

describe("shares", () => {
  test("a table's shares add to 100%", () => {
    const t = breakdownTables(rows, sizes, null, "cost", all)
    const share = shareIn("cost")
    const sum = t.modelTable.reduce((n, r) => n + share(r, t.modelSum), 0)
    expect(sum).toBeCloseTo(1)
  })
  test("a table with no whole has no shares", () => {
    const empty = breakdownTables([], sizes, null, "cost", all)
    expect(shareIn("cost")(empty.modelSum, empty.modelSum)).toBe(0)
  })
})
