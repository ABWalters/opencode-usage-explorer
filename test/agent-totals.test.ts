import { describe, expect, test } from "bun:test"
import { summarize } from "../src/model/summary.ts"
import { sessionDataset } from "../src/server/db/readers/session.ts"
import { UNKNOWN_AGENT } from "../src/model/agent-key.ts"
import { fixture, opus, small, tokens, tree } from "./server-fixture.ts"
import { sessionsAt, totalsAt } from "./usage-kit.ts"

/** Group by agent: the agent of each message, subagents under their own agent. */
const range = { tz: "UTC", from: 0, to: 1e6, bar: "day" } as const

describe("Totals by agent", () => {
  test("a subagent's messages count under its own agent, and the agents add up to the total", async () => {
    const t = await totalsAt(tree(), range)
    const by = Object.fromEntries(
      t.agents.map((a, i) => [
        a.name,
        t.rows.filter((r) => r.a === i).reduce((n, r) => n + r.cost, 0),
      ]),
    )
    // The tree: build 1, worker (child) 2, explore (grand) 3; the unrelated session has no agent.
    expect(by).toEqual({ build: 1, worker: 2, explore: 3, [UNKNOWN_AGENT]: 0 })
    expect(t.rows.reduce((n, r) => n + r.cost, 0)).toBe(6)
  })

  test("agents are listed largest first with the sessions they sent messages in", async () => {
    const f = fixture([
      ["a", "", "A", "build", "0"],
      ["b", "", "B", "build", "0"],
      ["sub", "a", "Sub", "explore", "0"],
    ])
    f.msg("a", "assistant", 1000, { agent: "build", model: opus, cost: 1, tokens: tokens(50, 1) })
    f.msg("a", "assistant", 2000, { agent: "build", model: opus, cost: 1, tokens: tokens(50, 1) })
    f.msg("b", "assistant", 3000, { agent: "build", model: small, cost: 1, tokens: tokens(5, 1) })
    f.msg("sub", "assistant", 4000, {
      agent: "explore",
      model: opus,
      cost: 1,
      tokens: tokens(1, 1),
    })
    const t = await totalsAt(f.db, range)
    expect(t.agents).toEqual([
      { name: "build", sessions: 2 },
      { name: "explore", sessions: 1 },
    ])
  })

  test("one agent split across two models gives one row per model", async () => {
    const f = fixture([["a", "", "A", "build", "0"]])
    f.msg("a", "assistant", 1000, { agent: "plan", model: opus, cost: 1, tokens: tokens(5, 1) })
    f.msg("a", "assistant", 1100, { agent: "plan", model: small, cost: 1, tokens: tokens(5, 1) })
    const t = await totalsAt(f.db, range)
    expect(t.agents).toHaveLength(1)
    expect(t.rows.map((r) => [r.m, r.a])).toEqual([
      [0, 0],
      [1, 0],
    ])
  })
})

describe("sessions list with subagents", () => {
  test("lists top-level sessions only; subagent cost is rolled into the parent", async () => {
    const all = { from: 0, to: 1e6, models: ["anthropic/opus"], limit: 10 }
    const { sessions } = await sessionsAt(tree(), 10_000, all)
    expect(sessions.map((s) => s.id).sort()).toEqual(["other", "root"])
    expect(sessions.find((s) => s.id === "root")?.cost).toBe(1 + 2 + 3)
  })
})

describe("session detail by agent", () => {
  test("splits the tree by the agent on each message", () => {
    const ds = sessionDataset(tree(), { id: "root", models: [] }, new Map(), 9999)
    const split = summarize(ds).detail?.split
    expect(split?.map((s) => [s.agent, s.cost]).sort()).toEqual([
      ["build", 1],
      ["explore", 3],
      ["worker", 2],
    ])
    expect(split?.reduce((n, s) => n + s.cost, 0)).toBe(6)
  })
})
