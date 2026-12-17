import { describe, expect, test } from "bun:test"
import { sessionDetail } from "../src/model/session-detail.ts"
import { timeline } from "../src/model/timeline.ts"
import type { Dataset } from "../src/model/dataset.ts"
import { detail, NOW, row } from "./fixtures.ts"

describe("sessionDetail", () => {
  const ds: Dataset = {
    now: NOW,
    models: [{ key: "p/a", provider: "p", id: "a", rate: [1, 5, 0.1, 1.25] }],
    sessions: [{ id: "ses_1", title: "One", tools: { read: 2, shell: 5 }, compactions: 1 }],
    units: [{ s: 0, id: "ses_1", title: "One", agent: "build", depth: 0, parent: -1, created: 0 }],
    agentNames: ["build"],
    rows: [
      row({
        t: 1000,
        input: 1_000_000,
        output: 100_000,
        cacheRead: 2_000_000,
        cacheWrite: 400_000,
        cost: 5,
      }),
      row({ t: 61_000, input: 0, cacheRead: 1_000_000, cost: 0.1 }),
    ],
  }
  test("drivers add up to the recorded cost; stats and tools", () => {
    const d = detail(ds, 0)
    expect(d.drivers.reduce((n, x) => n + x.cost, 0)).toBeCloseTo(5.1)
    expect([d.drivers[0]?.key, d.drivers[3]?.key]).toEqual(["input", "cacheRead"])
    expect(d.messages).toBe(2)
    expect(d.minutes).toBe(1)
    expect(d.peakContext).toBe(3_400_000)
    expect(d.hitRate).toBeCloseTo(3_000_000 / 4_400_000)
    expect(d.tools).toEqual([
      ["shell", 5],
      ["read", 2],
    ])
    expect(d.activity.reduce((n, x) => n + x, 0)).toBe(2)
  })
  test("unknown session", () => expect(sessionDetail(ds, 3)).toBeNull())
})

describe("timeline", () => {
  // Root (0) works at 1000, 3000 and 8000–8100. Subagents: A (1, from 1100 to 5000), B (2, parallel with A),
  // A's child A1 (3, dispatched at 2000), and C (4), dispatched at 9000 and never sent anything.
  const ds: Dataset = {
    now: NOW,
    models: [
      { key: "p/a", provider: "p", id: "a" },
      { key: "p/b", provider: "p", id: "b" },
    ],
    sessions: [{ id: "root", title: "Root", tools: {}, compactions: 0 }],
    agentNames: ["build"],
    units: [
      { s: 0, id: "root", title: "Root", agent: "build", depth: 0, parent: -1, created: 900 },
      { s: 0, id: "a", title: "Fix tests", agent: "worker", depth: 1, parent: 0, created: 1000 },
      { s: 0, id: "b", title: "Read logs", agent: "explore", depth: 1, parent: 0, created: 1200 },
      { s: 0, id: "a1", title: "Grep", agent: "explore", depth: 2, parent: 1, created: 2000 },
      { s: 0, id: "c", title: "Never ran", agent: "worker", depth: 1, parent: 0, created: 9000 },
    ],
    rows: [
      row({ u: 0, m: 0, t: 1000, input: 10, cost: 1 }),
      row({ u: 0, m: 0, t: 3000, input: 10, cost: 1 }),
      row({ u: 0, m: 0, t: 8000, e: 8100, input: 10, cost: 1 }),
      row({ u: 1, m: 1, t: 1100, e: 1500, input: 100, cost: 4 }),
      row({ u: 1, m: 1, t: 4500, e: 5000, output: 200, cost: 2 }),
      row({ u: 2, m: 0, t: 1300, e: 4000, input: 50, cost: 1.5 }),
      row({ u: 3, m: 0, t: 2100, e: 2600, input: 40, cost: 0.5 }),
    ],
  }
  const d = detail(ds, 0)

  test("spans the first message to the end of the last, with each subagent's own first and last", () => {
    const t = timeline(d, "tokens")
    expect([t.start, t.end]).toEqual([1000, 8100])
    const by = Object.fromEntries(t.lanes.map((l) => [ds.units[l.unit]?.id, l]))
    expect([by.a?.first, by.a?.last]).toEqual([1100, 5000])
    expect([by.b?.first, by.b?.last]).toEqual([1300, 4000])
    expect([by.root?.first, by.root?.last]).toEqual([1000, 8100])
    expect([by.c?.first, by.c?.last, by.c?.ran]).toEqual([null, null, false])
  })

  test("lanes run depth-first in start order, nested ones right under their parent, with the dispatch point", () => {
    const t = timeline(d, "tokens")
    expect(t.lanes.map((l) => [ds.units[l.unit]?.id, l.depth, l.parentLane])).toEqual([
      ["root", 0, -1],
      ["a", 1, 0],
      ["a1", 2, 1],
      ["b", 1, 0],
      ["c", 1, 0],
    ])
    expect(t.lanes.map((l) => l.kids)).toEqual([3, 1, 0, 0, 0])
    // Dispatch is the session's creation time, kept inside the timeline (c was created after the last message).
    expect(t.lanes.map((l) => l.dispatched)).toEqual([1000, 1000, 2000, 1200, 8100])
  })

  for (const metric of ["tokens", "cost"] as const) {
    test(`usage per bar adds up to the rolled-up total (${metric})`, () => {
      const t = timeline(d, metric)
      expect(t.lanes.reduce((n, l) => n + l.value, 0)).toBeCloseTo(t.total)
      expect(t.own + t.subagents).toBeCloseTo(t.total)
      expect(t.lanes.reduce((n, l) => n + l.share, 0)).toBeCloseTo(1)
      expect(t.lanes[1]?.value).toBe(metric === "cost" ? 6 : 300)
    })
  }

  test("a lane's model is the one it spent most on; a lane that never ran has none", () => {
    const t = timeline(d, "cost")
    expect(t.lanes.map((l) => l.model)).toEqual([0, 1, 0, 0, -1])
  })

  test("the root's activity strip counts only its own messages", () => {
    expect(timeline(d, "tokens").activity.reduce((n, x) => n + x, 0)).toBe(3)
  })

  test("a session with no subagents is one lane", () => {
    const solo: Dataset = {
      ...ds,
      units: ds.units.slice(0, 1),
      rows: ds.rows.filter((r) => r.u === 0),
    }
    const t = timeline(detail(solo, 0), "cost")
    expect(t.lanes).toHaveLength(1)
    expect(t.subagents).toBe(0)
    expect(t.own).toBe(t.total)
  })
})

describe("sessionDetail at scale", () => {
  test("a session with 2 million messages does not overflow the call stack", () => {
    const big: Dataset = {
      now: NOW,
      models: [{ key: "p/a", provider: "p", id: "a" }],
      sessions: [{ id: "s", title: "Big", tools: {}, compactions: 0 }],
      units: [{ s: 0, id: "s", title: "Big", agent: "build", depth: 0, parent: -1, created: 0 }],
      agentNames: ["build"],
      rows: Array.from({ length: 2_000_000 }, (_, i) => row({ t: 1000 + i, e: 1500 + i })),
    }
    const d = sessionDetail(big, 0)
    expect([d?.first, d?.last, d?.messages]).toEqual([1000, 1500 + 1_999_999, 2_000_000])
  })
})
