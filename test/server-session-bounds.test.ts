import { describe, expect, test } from "bun:test"
import { AGENTS_KEEP, keptAgents } from "../src/model/bound.ts"
import { readSession, readSessionDay } from "./session-kit.ts"
import { sessionAt } from "./usage-kit.ts"
import type { AgentRow } from "../src/wire/session.ts"
import { AGENTS_MAX, DAYS_MAX, IDLE_MAX } from "../src/wire/session.ts"
import { bytesOf, RESPONSE_MAX_BYTES, validOutput } from "./contract-kit.ts"
import { fixture, opus, small, tokens } from "./server-fixture.ts"
import { DAY, HOUR } from "../src/shared/time.ts"

const START = Date.UTC(2026, 0, 1) // bunfig.toml preloads TZ=UTC
const DAYS = 40
const SUBS = 400
const GRANDS = 50
const MODELS = { models: ["anthropic/opus", "openai/small"] }

/** A root with 400 subagents and 50 grandchildren, eight messages each, spread over 40 days. */
function bigTree() {
  const rows: Array<Array<string>> = [["root", "", "Root", "build", String(START)]]
  for (let i = 0; i < SUBS; i++) {
    rows.push([`c${i}`, "root", `Child ${i}`, "worker", String(START + (i % DAYS) * DAY + HOUR)])
  }
  for (let g = 0; g < GRANDS; g++) {
    rows.push([`g${g}`, `c${g}`, `Grand ${g}`, "explore", String(START + (g % DAYS) * DAY)])
  }
  const f = fixture(rows)
  const totals = { tokens: 0, cost: 0, messages: 0 }
  let n = 0
  for (const [id] of rows) {
    for (let j = 0; j < 8; j++) {
      n++
      const day = (n % DAYS) * DAY
      const cost = (n * 7) % 53 || 1
      const model = n % 3 === 0 ? small : opus
      const usage = tokens((n % 11) + 1, (n % 5) + 1)
      f.msg(id, "assistant", START + day + j * 3 * HOUR, {
        model,
        cost,
        tokens: usage,
        content: [{ type: "tool", name: n % 2 ? "read" : "grep" }],
      })
      totals.tokens +=
        usage.input + usage.output + usage.reasoning + usage.cache.read + usage.cache.write
      totals.cost += cost
      totals.messages++
    }
  }
  return { db: f.db, totals }
}

const row = (unit: number, parent: number, depth: number, cost: number): AgentRow => ({
  unit,
  depth,
  agent: "",
  title: "",
  model: 0,
  tokens: cost,
  cost,
  messages: 1,
  first: 0,
  last: 0,
  parent,
  created: 0,
})

describe("the bounds of a session that is larger than the lists", () => {
  const { db, totals } = bigTree()
  const summary = readSession(db, { id: "root", ...MODELS }, new Map(), 1)
  const detail = summary.detail
  if (!detail) {
    throw new Error("no detail")
  }

  test("agents: at most AGENTS_KEEP, the rest counted in omittedAgents", () => {
    expect(detail.agents.length).toBeLessThanOrEqual(AGENTS_KEEP)
    expect(detail.agents.length).toBeLessThanOrEqual(AGENTS_MAX)
    expect(detail.omittedAgents).toBe(1 + SUBS + GRANDS - detail.agents.length)
  })

  test("the kept agents are closed under ancestors and renumbered consistently", () => {
    for (const [i, a] of detail.agents.entries()) {
      expect(a.unit).toBe(i)
      if (a.depth === 0) {
        expect(a.parent).toBe(-1)
        continue
      }
      const parent = detail.agents[a.parent]
      expect(parent).toBeDefined()
      expect(parent?.depth).toBe(a.depth - 1)
      expect(a.parent).toBeLessThan(i)
    }
  })

  test("totals cover every message, not only the listed sessions", () => {
    expect(detail.tokens).toBe(totals.tokens)
    expect(detail.cost).toBeCloseTo(totals.cost)
    expect(detail.messages).toBe(totals.messages)
    expect(summary.days).toHaveLength(DAYS)
    expect(summary.days.length).toBeLessThanOrEqual(DAYS_MAX)
  })

  test("idle gaps are bounded", () => {
    expect(detail.idle.length).toBeLessThanOrEqual(IDLE_MAX)
  })

  test("the summary validates against the contract and stays under the response budget", async () => {
    const full = await sessionAt(db, 1, { id: "root", ...MODELS })
    validOutput("session", full)
    expect(bytesOf(full)).toBeLessThan(RESPONSE_MAX_BYTES)
  })

  test("a day of the same tree is bounded too", () => {
    const day = readSessionDay(
      db,
      { id: "root", ...MODELS, from: START + 5 * DAY, to: START + 6 * DAY },
      new Map(),
      1,
    )
    validOutput("sessionDay", day)
    expect(day.detail?.agents.length ?? 0).toBeLessThanOrEqual(AGENTS_KEEP)
    expect(bytesOf(day)).toBeLessThan(RESPONSE_MAX_BYTES)
  })
})

describe("keptAgents", () => {
  test("a costly grandchild brings its parent and root, though they cost nothing", () => {
    const agents = [
      row(0, -1, 0, 0),
      ...Array.from({ length: AGENTS_KEEP }, (_, i) => row(i + 1, 0, 1, 1)),
      row(AGENTS_KEEP + 1, 1, 2, 1000),
    ]
    const kept = keptAgents(agents).map((a) => a.unit)
    expect(kept).toContain(0)
    expect(kept).toContain(1)
    expect(kept).toContain(AGENTS_KEEP + 1)
    expect(kept.length).toBeLessThanOrEqual(AGENTS_KEEP)
  })

  test("a list within the budget is returned as it is", () => {
    const agents = [row(0, -1, 0, 0), row(1, 0, 1, 5)]
    expect(keptAgents(agents)).toBe(agents)
  })
})
