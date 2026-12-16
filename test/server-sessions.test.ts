import { describe, expect, test } from "bun:test"
import { parseRates } from "../src/server/rates.ts"
import { sessionsAt } from "./usage-kit.ts"
import { tree } from "./server-fixture.ts"

/** Every fixture time is below this, so the whole tree is inside the hot window (read live). */
const NOW = 10_000

describe("readSessions", () => {
  const all = { from: 0, to: 1e6, models: ["openai/small", "anthropic/opus"], limit: 10 }

  test("rolls subagents into the root; a compaction row is not usage", async () => {
    const { sessions, total } = await sessionsAt(tree(), NOW, all)
    const root = sessions.find((s) => s.id === "root")
    expect(root).toMatchObject({ title: "Root", cost: 1 + 2 + 3, first: 1000, last: 2500 })
    // Root, child and grand assistant rows only: (input+output+reasoning+cache read+cache write).
    expect(root?.tokens).toBe(5 + 6 + 1 + 10 + 2 + (7 + 8 + 1 + 10 + 2) + (2 + 2 + 1 + 10 + 2))
    // The model index points into the request's order, not the database's.
    expect(root?.model).toBe(1)
    expect(sessions.find((s) => s.id === "other")?.model).toBe(0)
    expect(total).toEqual({ tokens: 2, cost: 1 }) // "other" cost nothing
  })

  test("the union of the top sessions by tokens and by cost, each once", async () => {
    const { sessions } = await sessionsAt(tree(), NOW, { ...all, limit: 1 })
    expect(sessions.map((s) => s.id)).toEqual(["root"])
    // "other" has tokens but no cost; with room for two by tokens it joins.
    const two = await sessionsAt(tree(), NOW, { ...all, limit: 2 })
    expect(two.sessions.map((s) => s.id).sort()).toEqual(["other", "root"])
  })

  test("only counts usage inside the range and for the focused model", async () => {
    const range = await sessionsAt(tree(), NOW, { ...all, from: 2400, to: 3500 })
    expect(range.sessions.map((s) => [s.id, s.cost])).toEqual([
      ["root", 3],
      ["other", 0],
    ])
    const focus = await sessionsAt(tree(), NOW, { ...all, model: "openai/small" })
    expect(focus.sessions.map((s) => s.id)).toEqual(["other"])
    const late = await sessionsAt(tree(), NOW, { ...all, from: 7000 })
    expect(late.total).toEqual({ tokens: 0, cost: 0 })
  })
})

test("parseRates reads the base price tier", () => {
  const rates = parseRates({
    data: [
      {
        providerID: "p",
        id: "m",
        cost: [
          { input: 1, output: 2, cache: { read: 3, write: 4 } },
          { tier: "long", input: 9 },
        ],
      },
    ],
  })
  expect(rates.get("p/m")).toEqual([1, 2, 3, 4])
})
