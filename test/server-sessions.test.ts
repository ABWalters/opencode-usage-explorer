import { describe, expect, test } from "bun:test"
import { parseRates } from "../src/server/rates.ts"
import { HOUR, MAX_WINDOW_MS, MINUTE } from "../src/shared/time.ts"
import { validOutput } from "./contract-kit.ts"
import { sessionsAt } from "./usage-kit.ts"
import { fixture, opus, small, tokens, tree } from "./server-fixture.ts"

/** Month is 0-based, as in Date.UTC. */
const utc = (month: number, day: number, hour = 0) => Date.UTC(2026, month, day, hour)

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

describe("readSessions days", () => {
  // A message at 03:00 UTC on 10 March 2026. Los Angeles is still on 9 March (UTC-7 since the 8th);
  // Berlin is on 10 March (UTC+1 until the 29th).
  const LATE = utc(2, 10, 3)
  const range = { from: utc(2, 1), to: utc(2, 20), models: ["anthropic/opus", "openai/small"] }
  /** Input 1 + output 1 + reasoning 1 + cache read 10 + cache write 2. */
  const ONE = 15

  test("a session's day is the day on the viewer's clock, not the server's", async () => {
    const f = fixture([["s", "", "Solo", "build", "0"]])
    f.msg("s", "assistant", LATE, { model: opus, cost: 1, tokens: tokens(1, 1) })
    const la = await sessionsAt(f.db, NOW, { ...range, limit: 5, tz: "America/Los_Angeles" })
    expect(la.sessions[0]?.days).toEqual([{ day: utc(2, 9, 7), tokens: ONE, cost: 1 }])
    const berlin = await sessionsAt(f.db, NOW, { ...range, limit: 5, tz: "Europe/Berlin" })
    expect(berlin.sessions[0]?.days).toEqual([{ day: utc(2, 9, 23), tokens: ONE, cost: 1 }])
  })

  test("a subagent's days roll up into its root's, and the days add up to the item", async () => {
    const f = fixture([
      ["r", "", "Root", "build", "0"],
      ["c", "r", "Child", "worker", "0"],
    ])
    f.msg("r", "assistant", utc(2, 9, 12), { model: opus, cost: 1, tokens: tokens(1, 1) })
    f.msg("c", "assistant", utc(2, 10, 12), { model: opus, cost: 2, tokens: tokens(2, 2) })
    const { sessions } = await sessionsAt(f.db, NOW, { ...range, limit: 5, tz: "UTC" })
    expect(sessions).toHaveLength(1)
    const root = sessions[0]
    expect(root?.days).toEqual([
      { day: utc(2, 9), tokens: ONE, cost: 1 },
      { day: utc(2, 10), tokens: 17, cost: 2 },
    ])
    expect(root?.days.reduce((n, d) => n + d.tokens, 0)).toBe(root?.tokens)
    expect(root?.days.reduce((n, d) => n + d.cost, 0)).toBe(root?.cost)
  })

  test("the model filter applies to the days too", async () => {
    const f = fixture([["s", "", "Solo", "build", "0"]])
    f.msg("s", "assistant", utc(2, 9, 12), { model: opus, cost: 1, tokens: tokens(1, 1) })
    f.msg("s", "assistant", utc(2, 10, 12), { model: small, cost: 4, tokens: tokens(1, 1) })
    const { sessions } = await sessionsAt(f.db, NOW, {
      ...range,
      limit: 5,
      tz: "UTC",
      model: "openai/small",
    })
    expect(sessions[0]?.days).toEqual([{ day: utc(2, 10), tokens: ONE, cost: 4 }])
  })

  test("a session with no usage in range has no days", async () => {
    const { sessions } = await sessionsAt(tree(), NOW, { ...range, from: 7000, to: 8000, limit: 5 })
    expect(sessions).toEqual([])
  })
})

/** One message every 12 hours, from a quarter hour in, plus one at the end: every local date gets one. */
const everyHalfDay = (from: number, to: number) => {
  const times = [to]
  for (let t = from + 15 * MINUTE; t <= to; t += 12 * HOUR) {
    times.push(t)
  }
  return times
}

describe("readSessions days across a clock change", () => {
  const models = ["anthropic/opus", "openai/small"]

  test.each([
    // 8 March 2026 (Los Angeles springs forward): the window touches 32 local dates.
    ["spring forward", Date.UTC(2026, 2, 8, 7, 30), 32],
    // 24 October 2026 (Los Angeles falls back on 1 November): the window touches 31 local dates.
    ["fall back", Date.UTC(2026, 9, 24), 31],
  ])(
    "%s: every local date the window touches is kept, and the schema accepts it",
    async (_, from, dates) => {
      const to = from + MAX_WINDOW_MS
      const f = fixture([["s", "", "Long", "build", "0"]])
      const times = everyHalfDay(from, to)
      for (const t of times) {
        f.msg("s", "assistant", t, { model: opus, cost: 1, tokens: tokens(1, 1) })
      }
      const result = await sessionsAt(f.db, NOW, {
        from,
        to,
        models,
        limit: 5,
        tz: "America/Los_Angeles",
      })
      validOutput("sessions", result)
      const item = result.sessions[0]
      expect(item?.days).toHaveLength(dates)
      // No usage is dropped: the days add up to the item, which holds every message.
      expect(item?.tokens).toBe(times.length * 15)
      expect(item?.days.reduce((n, d) => n + d.tokens, 0)).toBe(times.length * 15)
      expect(item?.days.reduce((n, d) => n + d.cost, 0)).toBe(times.length)
    },
  )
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
