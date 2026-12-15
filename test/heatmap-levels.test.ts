import { describe, expect, test } from "bun:test"
import { type Cell, heatmap } from "../src/model/heatmap.ts"
import { rangeFor } from "../src/model/range.ts"
import { at, NOW, row } from "./fixtures.ts"

const cells = (columns: Cell[][]) => columns.flat().filter((c): c is NonNullable<Cell> => !!c)

describe("heatmap levels", () => {
  // 25 active days in October, tokens rising by day: 1 Oct is the quietest, 25 Oct the busiest.
  // With this many days the top cut (92nd percentile) sits below the busiest day. The busiest days
  // still take the top level, 4; no level above 4 exists.
  const rows = Array.from({ length: 25 }, (_, i) => row({ t: at(9, i + 1), m: 0, input: i + 1 }))
  const h = heatmap(rows, 8, "tokens", rangeFor("calendar", "week", NOW), NOW)
  const levelOn = (day: number) =>
    cells(h.columns).find((c) => c.day === new Date(2026, 9, day).getTime())?.level

  test("no level goes past 4, the top style", () => {
    expect(Math.max(...cells(h.columns).map((c) => c.level))).toBe(4)
  })

  test("the busiest days take the top level instead of an empty level 5", () => {
    expect(levelOn(25)).toBe(4)
    expect(levelOn(24)).toBe(4)
    expect(levelOn(1)).toBe(1)
  })
})
