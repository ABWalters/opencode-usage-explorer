import { describe, expect, test } from "bun:test"
import { fieldBoxes, litSessions, sessionBlocks, sessionMapNote } from "../src/model/session-map.ts"
import { DAY } from "../src/shared/time.ts"
import type { SessionListItem } from "../src/wire/sessions.ts"

const d0 = Date.UTC(2026, 11, 14)
const d1 = d0 + DAY

const session = (id: string, tokens: number, cost: number, days: Array<[number, number, number]>) =>
  ({
    id,
    title: id,
    tokens,
    cost,
    first: d0,
    last: d1,
    model: 0,
    days: days.map(([day, t, c]) => ({ day, tokens: t, cost: c })),
  }) satisfies SessionListItem

const a = session("a", 900, 9, [
  [d0, 600, 6],
  [d1, 300, 3],
])
const b = session("b", 500, 5, [[d1, 500, 5]])
const c = session("c", 200, 2, [[d0, 200, 2]])
const all = [a, b, c]

/** The drawn session ids. */
const sessionIds = (boxes: Array<{ id: string }>) => boxes.map((x) => x.id)

describe("sessionBlocks for a period", () => {
  test("draws each session by its period value, largest first; the total is their sum", () => {
    const source = sessionBlocks(all, "cost", 20)
    expect(source.blocks.map((i) => [i.id, i.value])).toEqual([
      ["a", 9],
      ["b", 5],
      ["c", 2],
    ])
    expect(source.total).toBeCloseTo(16)
  })

  test("the limit keeps the largest sessions", () => {
    expect(sessionBlocks(all, "tokens", 2).blocks.map((i) => i.id)).toEqual(["a", "b"])
  })

  test("a session with no usage in the metric is left out", () => {
    const quiet = session("q", 0, 4, [])
    expect(sessionBlocks([quiet, b], "tokens", 20).blocks.map((i) => i.id)).toEqual(["b"])
  })

  test("the cost caption counts sessions returned for token usage with no recorded cost", () => {
    const free = session("free", 500, 0, [[d0, 500, 0]])
    expect(sessionBlocks([b, free], "cost", 20).blocks.map((i) => i.id)).toEqual(["b"])
    expect(sessionMapNote(1, 2, "cost")).toBe("1 of 2 sessions shown · area = cost")
  })

  test("draws every fitting session", () => {
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 20), 600, 300)
    expect(boxes.length).toBe(2)
  })

  test("a session beyond the source limit is not drawn", () => {
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 1), 600, 300)
    expect(sessionIds(boxes)).toEqual(["a"])
  })
})

describe("sessionBlocks for a selected day", () => {
  test("sizes each session by what it used that day, with the day's total", () => {
    const source = sessionBlocks(all, "cost", 20, { start: d0, total: 8 })
    expect(source.blocks.map((i) => [i.id, i.value])).toEqual([
      ["a", 6],
      ["c", 2],
    ])
    expect(source.total).toBe(8)
  })

  test("a session with no usage that day is not drawn", () => {
    const source = sessionBlocks([b], "cost", 20, { start: d0, total: 0 })
    expect(source.blocks).toEqual([])
  })
})

describe("litSessions", () => {
  test("lights the sessions with usage on the hovered day", () => {
    expect([...litSessions(all, d0)].sort()).toEqual(["a", "c"])
    expect([...litSessions(all, d1)].sort()).toEqual(["a", "b"])
  })

  test("no session has usage on a day outside the period", () => {
    expect(litSessions(all, d0 - DAY).size).toBe(0)
  })
})

describe("fieldBoxes", () => {
  test("every box sits inside the field", () => {
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 20), 600, 300)
    expect(boxes.length).toBe(2)
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.top).toBeGreaterThanOrEqual(0)
      expect(box.left + box.width).toBeLessThanOrEqual(600)
      expect(box.top + box.height).toBeLessThanOrEqual(300)
    }
  })

  test("drops lowest-ranked sessions until all remaining slots fit", () => {
    const many = Array.from({ length: 30 }, (_, i) => session(`s${i}`, 1000 - i * 30, 1, []))
    const boxes = fieldBoxes(sessionBlocks(many, "tokens", 30), 300, 200)
    expect(sessionIds(boxes).length).toBeGreaterThan(0)
    expect(sessionIds(boxes).length).toBeLessThan(30)
    expect(sessionIds(boxes)[0]).toBe("s0")
    for (const box of boxes) {
      expect(box.width).toBeGreaterThanOrEqual(112)
      expect(box.height).toBeGreaterThanOrEqual(80)
    }
  })

  test("shows the top session when the field is narrower than the normal slot minimum", () => {
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 20), 80, 120)
    expect(sessionIds(boxes)).toEqual(["a"])
    expect(boxes[0]?.width).toBe(76)
  })
})
