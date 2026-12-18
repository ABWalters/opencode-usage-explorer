import { describe, expect, test } from "bun:test"
import { fieldBoxes, litSessions, REST_ID, sessionBlocks } from "../src/model/session-map.ts"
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

/** The drawn sessions' ids, without the rest. */
const sessionIds = (boxes: Array<{ id: string }>) =>
  boxes.flatMap((x) => (x.id === REST_ID ? [] : [x.id]))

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

  test("draws no rest when every session is drawn", () => {
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 20), 600, 300)
    expect(boxes.some((x) => x.rest)).toBe(false)
  })

  test("a session beyond the limit folds into the rest, so the period's usage is still shown", () => {
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 1), 600, 300)
    expect(sessionIds(boxes)).toEqual(["a"])
    expect(boxes.find((x) => x.rest)?.value).toBeCloseTo(7)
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

describe("fieldBoxes: the rest of a day", () => {
  test("the rest of the day's total is one block, after the sessions", () => {
    // Day total 10: a and c account for 8, so 2 is other sessions.
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 20, { start: d0, total: 10 }), 600, 300)
    const rest = boxes.find((x) => x.rest)
    expect(rest?.id).toBe(REST_ID)
    expect(rest?.value).toBeCloseTo(2)
    expect(rest?.title).toBe("")
  })

  test("a rest under half a percent of the day is not drawn", () => {
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 20, { start: d0, total: 8.02 }), 600, 300)
    expect(boxes.some((x) => x.rest)).toBe(false)
  })

  test("the rest never goes below zero when the sessions add up to more than the day", () => {
    // Rounding or a stale total can make the listed sessions exceed the day; the rest is 0.
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 20, { start: d0, total: 7 }), 600, 300)
    expect(boxes.find((x) => x.rest)).toBeUndefined()
    expect(boxes.reduce((n, x) => n + x.value, 0)).toBeCloseTo(8)
  })

  test("a session beyond the limit falls into the rest", () => {
    const boxes = fieldBoxes(sessionBlocks(all, "cost", 1, { start: d0, total: 8 }), 600, 300)
    expect(boxes.map((x) => x.id).sort()).toEqual(["a", REST_ID].sort())
    expect(boxes.find((x) => x.rest)?.value).toBeCloseTo(2)
  })

  test("sessions that the field drops fold into the rest, which keeps the day's total", () => {
    // 13 sessions on one day, total 1000, in a field too small for them all: the ones
    // that do not fit are not drawn, and their usage is the rest, not lost.
    const values = [400, 300, 100, 50, 40, 30, 25, 20, 15, 10, 5, 3, 2]
    const day = values.map((v, i) => session(`s${i}`, v, v, [[d0, v, v]]))
    const boxes = fieldBoxes(sessionBlocks(day, "tokens", 20, { start: d0, total: 1000 }), 392, 200)
    const rest = boxes.find((x) => x.rest)
    expect(sessionIds(boxes).length).toBeLessThan(values.length)
    expect(rest).toBeDefined()
    expect(rest?.value).toBeGreaterThan(0.005 * 1000)
    expect(boxes.reduce((n, x) => n + x.value, 0)).toBeCloseTo(1000)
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
    expect(boxes.length).toBe(3)
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.top).toBeGreaterThanOrEqual(0)
      expect(box.left + box.width).toBeLessThanOrEqual(600)
      expect(box.top + box.height).toBeLessThanOrEqual(300)
    }
  })

  test("the largest session is first in value, and small blocks drop off the end", () => {
    const many = Array.from({ length: 30 }, (_, i) => session(`s${i}`, 1000 - i * 30, 1, []))
    const boxes = fieldBoxes(sessionBlocks(many, "tokens", 30), 300, 200)
    expect(sessionIds(boxes).length).toBeGreaterThanOrEqual(3)
    expect(sessionIds(boxes).length).toBeLessThan(30)
    expect(sessionIds(boxes)[0]).toBe("s0")
  })
})
