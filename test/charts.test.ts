import { describe, expect, test } from "bun:test"
import { bucketTotals, modelTotals } from "../src/model/buckets.ts"
import { heatmap } from "../src/model/heatmap.ts"
import { packRows } from "../src/model/pack.ts"
import { rangeFor } from "../src/model/range.ts"
import { rowsIn } from "../src/model/rows.ts"
import { at, NOW, row } from "./fixtures.ts"

describe("bucketTotals", () => {
  const rows = [
    row({ t: at(10, 10, 9), m: 0, input: 100, cost: 1 }),
    row({ t: at(10, 10, 9), m: 1, output: 50, cost: 2 }),
    row({ t: at(10, 9, 23), m: 0, cacheRead: 1000, cost: 3 }),
    row({ t: at(9, 11, 12), m: 0, input: 7 }), // before every range
    row({ t: NOW + 1, m: 0, input: 9 }), // after now
  ]

  test("daily bars sum tokens per model", () => {
    const r = rangeFor("calendar", "week", NOW)
    const b = bucketTotals(rows, r, "tokens", 2)
    expect(b.map((x) => x.total)).toEqual([1000, 150])
    expect(b[1]?.perModel).toEqual([100, 50])
  })

  test("hourly bars and the cost metric", () => {
    const r = rangeFor("calendar", "day", NOW)
    const b = bucketTotals(rows, r, "cost", 2)
    expect(b).toHaveLength(16)
    expect(b[9]?.total).toBe(3)
    expect(b.reduce((n, x) => n + x.total, 0)).toBe(3)
  })

  test("a model filter and relative month window", () => {
    const month = rangeFor("relative", "month", NOW)
    expect(bucketTotals(rows, month, "tokens", 2, 1).reduce((n, x) => n + x.total, 0)).toBe(50)
    expect(rowsIn(rows, month)).toHaveLength(3)
  })
})

describe("modelTotals and heatmap", () => {
  const rows = [
    row({
      t: at(10, 10),
      m: 0,
      input: 1,
      output: 2,
      reasoning: 3,
      cacheRead: 4,
      cacheWrite: 5,
      cost: 1.5,
    }),
    row({ t: at(10, 3), m: 1, input: 10 }),
  ]
  test("model totals split input, output (with reasoning) and cache", () => {
    const [a, b] = modelTotals(rows, 3)
    expect(a).toMatchObject({ model: 0, tokens: 15, input: 1, output: 5, cache: 9, cost: 1.5 })
    expect(b).toMatchObject({ model: 1, tokens: 10 })
  })

  test("heatmap: Monday-first columns, no cells after today, range highlighted", () => {
    const range = rangeFor("calendar", "week", NOW)
    const h = heatmap(rows, 4, "tokens", range, NOW)
    expect(h.columns).toHaveLength(4)
    const last = h.columns[3] as NonNullable<(typeof h.columns)[number]>
    expect(last.map((c) => c !== null)).toEqual([true, true, false, false, false, false, false])
    expect(last.map((c) => c?.inRange)).toEqual([
      true,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    expect(last[1]?.level).toBeGreaterThan(0)
    expect((h.columns[2] as NonNullable<(typeof h.columns)[number]>)[0]?.inRange).toBe(false)
  })
})

describe("packRows", () => {
  const items = [3, 9, 1, 6, 2, 5].map((value, i) => ({ id: `t${i}`, value }))
  const tiles = packRows(items, 400, 300)

  test("largest first, top-left, areas in proportion", () => {
    expect(tiles[0]).toMatchObject({ id: "t1", x: 0, y: 0 })
    expect(tiles.map((t) => t.id)).toEqual(["t1", "t3", "t5", "t0", "t4", "t2"])
    const total = items.reduce((n, i) => n + i.value, 0)
    for (const t of tiles)
      expect((t.w * t.h) / (400 * 300)).toBeCloseTo(
        (items.find((i) => i.id === t.id) as { value: number }).value / total,
      )
  })

  test("fills the area edge to edge", () => {
    expect(tiles.reduce((n, t) => n + t.w * t.h, 0)).toBeCloseTo(400 * 300)
    expect(Math.max(...tiles.map((t) => t.x + t.w))).toBeCloseTo(400)
    expect(Math.max(...tiles.map((t) => t.y + t.h))).toBeCloseTo(300)
  })

  test("empty input", () => expect(packRows([], 10, 10)).toEqual([]))
})
