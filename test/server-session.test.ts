import { describe, expect, test } from "bun:test"
import { dayDetail } from "../src/model/day-slice.ts"
import { daysOf } from "../src/model/days.ts"
import { sessionDetail } from "../src/model/session-detail.ts"
import { sessionDataset } from "../src/server/db/readers/session.ts"
import { readSession, readSessionDay } from "./session-kit.ts"
import type { SessionInfo } from "../src/types.ts"
import { opus, tokens, tree } from "./server-fixture.ts"

describe("readSession", () => {
  const req = { id: "root", models: ["openai/small", "anthropic/opus"] }
  const rates = new Map([
    ["anthropic/opus", [5, 25, 0.5, 6.25] as [number, number, number, number]],
  ])

  test("the tree's dataset: messages, every session as a unit, tool counts, caller's model order", () => {
    const ds = sessionDataset(tree(), req, rates, 9999)
    expect(ds.models.map((m) => m.key)).toEqual(["openai/small", "anthropic/opus"])
    expect(ds.models[1]?.rate).toEqual([5, 25, 0.5, 6.25])
    expect(ds.sessions[0]).toMatchObject({
      id: "root",
      title: "Root",
      tools: { read: 2, shell: 1, grep: 1 },
      compactions: 1,
    })
    expect(ds.units.map((u) => [u.id, u.s, u.agent, u.depth, u.parent, u.created])).toEqual([
      ["root", 0, "build", 0, -1, 900],
      ["child", 0, "worker", 1, 0, 1500],
      ["grand", 0, "explore", 2, 1, 2200],
    ])
    expect(ds.rows.map((r) => [r.u, r.m, r.t, r.e, r.cost])).toEqual([
      [0, 1, 1000, 1000, 1],
      [1, 1, 2000, 2300, 2], // end time comes from the message's completed time
      [2, 1, 2500, 2500, 3],
      [0, 1, 4000, 4000, 0.5],
    ])
    expect(ds.rows[0]).toEqual({
      s: 0,
      u: 0,
      m: 1,
      t: 1000,
      e: 1000,
      input: 5,
      output: 6,
      reasoning: 1,
      cacheRead: 10,
      cacheWrite: 2,
      cost: 1,
    })
  })

  test("the summary is the detail and days of that dataset, within the bounds", () => {
    const db = tree()
    const ds = sessionDataset(db, req, rates, 9999)
    const summary = readSession(db, req, rates, 9999)
    expect(summary).toEqual({
      id: "root",
      title: "Root",
      models: ds.models,
      detail: sessionDetail(ds, 0),
      days: daysOf(ds),
    })
    expect(summary.detail).toMatchObject({
      cost: 6.5,
      messages: 3,
      compactions: 1,
      omittedAgents: 0,
      tools: [
        ["read", 2],
        ["grep", 1],
        ["shell", 1],
      ],
    })
    expect(summary.detail?.agents.map((a) => [a.unit, a.parent, a.depth])).toEqual([
      [0, -1, 0],
      [1, 0, 1],
      [2, 1, 2],
    ])
  })

  test("models the caller hasn't seen follow its list", () => {
    expect(
      readSession(tree(), { id: "other", models: [] }, new Map(), 1).models.map((m) => m.key),
    ).toEqual(["openai/small"])
    expect(
      readSession(tree(), { id: "root", models: ["x/y"] }, new Map(), 1).models.map((m) => m.key),
    ).toEqual(["x/y", "anthropic/opus"])
  })

  test("an unknown session is an error", () => {
    expect(() => readSession(tree(), { id: "nope", models: [] }, new Map(), 1)).toThrow(
      "Unknown session",
    )
    expect(() =>
      readSessionDay(tree(), { id: "nope", models: [], from: 0, to: 1 }, new Map(), 1),
    ).toThrow("Unknown session")
  })
})

describe("readSessionDay", () => {
  const req = { id: "root", models: ["openai/small", "anthropic/opus"] }
  const rates = new Map([
    ["anthropic/opus", [5, 25, 0.5, 6.25] as [number, number, number, number]],
  ])

  test("a day is the day detail of the same rows, for every window", () => {
    const db = tree()
    const ds = sessionDataset(db, req, rates, 9999)
    for (const [from, to] of [
      [0, 2400],
      [2000, 3000],
      [2400, 4001],
      [0, 1e12],
    ] as const) {
      const day = readSessionDay(db, { ...req, from, to }, rates, 9999)
      // A day carries no whole-tree tool counts; its compactions are the ones inside it (at 4000).
      const info = ds.sessions[0] as SessionInfo
      const own = { ...info, tools: {}, compactions: from <= 4000 && 4000 < to ? 1 : 0 }
      const part = { ...ds, sessions: [own] }
      expect(day).toEqual({ models: ds.models, detail: dayDetail(part, from, to).detail })
      expect(day.detail?.tools ?? []).toEqual([])
    }
  })

  test("an empty day has no detail", () => {
    expect(readSessionDay(tree(), { ...req, from: 5000, to: 6000 }, rates, 1)).toEqual({
      models: readSessionDay(tree(), { ...req, from: 0, to: 1 }, rates, 1).models,
      detail: null,
    })
  })

  test("only the window's messages count: messages outside it change nothing in the day", () => {
    const db = tree()
    const window = { ...req, from: 2000, to: 3000 }
    const before = readSessionDay(db, window, rates, 1)
    db.run(
      "INSERT INTO session_message (id, session_id, type, time_created, data) VALUES ('x', 'root', 'assistant', 9000, ?)",
      [JSON.stringify({ model: opus, cost: 100, tokens: tokens(1, 1), content: [] })],
    )
    expect(readSessionDay(db, window, rates, 1)).toEqual(before)
    expect(readSession(db, req, rates, 1).detail?.cost).toBeCloseTo(106.5)
  })
})
