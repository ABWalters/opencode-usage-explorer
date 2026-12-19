import { describe, expect, test } from "bun:test"
import { boundTotals } from "../src/server/totals-bounds.ts"
import type { ModelInfo } from "../src/wire/shared.ts"
import type { Slice } from "../src/wire/totals.ts"
import { AGENT_NAMES_MAX, MODELS_MAX } from "../src/wire/shared.ts"
import { SLICES_MAX } from "../src/wire/totals.ts"
import { validOutput } from "./contract-kit.ts"
import { sessionAt, sessionsAt, totalsAt } from "./usage-kit.ts"
import { fixture, tokens } from "./server-fixture.ts"
import { DAY } from "../src/shared/time.ts"
import { DbError } from "../src/server/db/errors.ts"
import { SessionsRequest } from "../src/wire/sessions.ts"
import { TotalsRequest } from "../src/wire/totals.ts"

const NOW = Date.UTC(2026, 10, 10, 15, 30)
const models = (n: number): Array<ModelInfo> =>
  Array.from({ length: n }, (_, i) => ({ key: `p/m${i}`, provider: "p", id: `m${i}` }))
const agentList = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `a${i}`, sessions: 1 }))
/** Each agent in a session of its own, unless `share` puts agents `from` and up in one session. */
const sessionSets = (n: number, share = n) =>
  Array.from({ length: n }, (_, i) => new Set([i >= share ? "shared" : `s${i}`]))
const slice = (m: number, t: number, input = 1, a = 0): Slice => ({
  m,
  a,
  t,
  input,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  cost: input / 10,
})

const sum = (rs: Array<Slice>) => rs.reduce((n, r) => n + r.input, 0)

const rejection = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (error) {
    return error as DbError
  }
  throw new Error("expected a rejection")
}

describe("totals bounds", () => {
  test("models past the limit fold into one 'other', keeping every total", () => {
    const rows = models(260).flatMap((_, m) => [slice(m, 1000, m + 1), slice(m, 2000, 2)])
    const out = boundTotals(models(260), agentList(1), sessionSets(1), rows)
    expect(out.models).toHaveLength(MODELS_MAX)
    expect(out.models.slice(0, MODELS_MAX - 1)).toEqual(models(260).slice(0, MODELS_MAX - 1))
    expect(out.models.at(-1)?.key).toBe("other/other")
    expect(out.rows.every((r) => r.m < MODELS_MAX)).toBe(true)
    expect(sum(out.rows)).toBe(sum(rows))
    // One other-bucket per time, summing the folded models.
    const other = out.rows.filter((r) => r.m === MODELS_MAX - 1)
    expect(other.map((r) => r.t)).toEqual([1000, 2000])
    expect(other[1]?.input).toBe(2 * (260 - (MODELS_MAX - 1)))
  })

  test("rows past the limit drop the oldest buckets whole", () => {
    const ms = models(50)
    const rows = Array.from({ length: 200 }, (_, d) => ms.map((_, m) => slice(m, d * DAY))).flat()
    expect(rows.length).toBeGreaterThan(SLICES_MAX)
    const out = boundTotals(ms, agentList(1), sessionSets(1), rows)
    expect(out.rows.length).toBeLessThanOrEqual(SLICES_MAX)
    const first = out.rows[0]?.t
    expect(out.rows.filter((r) => r.t === first)).toHaveLength(ms.length)
    expect(out.rows.at(-1)?.t).toBe(199 * DAY)
  })

  test("a database with 230 models answers Totals inside the schema", async () => {
    const f = fixture([["s", "", "S", "", "0"]])
    for (let i = 0; i < 230; i++) {
      f.msg("s", "assistant", NOW - 3 * DAY + i * 1000, {
        model: { id: `m${i}`, providerID: "p" },
        cost: 1,
        tokens: tokens(i + 1, 1),
        content: [],
      })
    }
    const req = { tz: "UTC", from: NOW - 10 * DAY, to: NOW, bar: "day" as const }
    const t = validOutput("totals", await totalsAt(f.db, req)) as Awaited<
      ReturnType<typeof totalsAt>
    >
    expect(t.models).toHaveLength(MODELS_MAX)
    expect(t.models[0]?.key).toBe("p/m229")
  })
})

describe("session models bound", () => {
  test("a tree with more models than the limit shares the last entry", async () => {
    const f = fixture([["root", "", "Root", "build", "0"]])
    for (let i = 0; i < 230; i++) {
      f.msg("root", "assistant", 1000 + i, {
        model: { id: `m${i}`, providerID: "p" },
        cost: 1,
        tokens: tokens(1, 1),
        content: [],
      })
    }
    const req = { id: "root", models: ["p/m5", "p/m0"] }
    const s = await sessionAt(f.db, 1, req)
    validOutput("session", s)
    expect(s.models).toHaveLength(MODELS_MAX)
    expect(s.models.slice(0, 2).map((m) => m.key)).toEqual(["p/m5", "p/m0"])
    expect(s.models.at(-1)?.key).toBe("other/other")
    expect(s.detail?.model).toBeLessThan(MODELS_MAX)
  })
})

describe("time range bounds", () => {
  const FROM = Date.UTC(2026, 10, 1)
  const MONTH = 30 * DAY
  const db = fixture([["s", "", "S", "", "0"]]).db
  const req = (to: number) => ({ tz: "UTC", from: FROM, to, bar: "day" as const })
  const sessionReq = (to: number) => ({ from: FROM, to, models: [], limit: 5 })

  test("totals and sessions accept exactly 30 days", async () => {
    await expect(totalsAt(db, req(FROM + MONTH))).resolves.toMatchObject({ rows: [] })
    await expect(sessionsAt(db, FROM, sessionReq(FROM + MONTH))).resolves.toBeDefined()
  })

  test("totals and sessions reject 30 days and 1 ms, and 400 days, as window-too-large", async () => {
    for (const to of [FROM + MONTH + 1, FROM + 400 * DAY]) {
      const totals = await rejection(totalsAt(db, req(to)))
      expect(totals).toBeInstanceOf(DbError)
      expect(totals.code).toBe("window-too-large")
      expect(totals.message).toContain("30 days")
      const sessions = await rejection(sessionsAt(db, FROM, sessionReq(to)))
      expect(sessions.code).toBe("window-too-large")
      expect(sessions.message).toContain("30 days")
    }
  })

  test("the wire schemas reject the same over-long range and accept 30 days", () => {
    expect(TotalsRequest.safeParse(req(FROM + MONTH)).success).toBe(true)
    expect(TotalsRequest.safeParse(req(FROM + MONTH + 1)).success).toBe(false)
    expect(SessionsRequest.safeParse(sessionReq(FROM + MONTH)).success).toBe(true)
    expect(SessionsRequest.safeParse(sessionReq(FROM + 400 * DAY)).success).toBe(false)
  })
})

describe("totals bounds, agents", () => {
  test("agents past the limit fold into one 'other', keeping every total", () => {
    const n = AGENT_NAMES_MAX + 10
    const rows = Array.from({ length: n }, (_, a) => slice(0, 1000, a + 1, a))
    const out = boundTotals(models(1), agentList(n), sessionSets(n), rows)
    expect(out.agents).toHaveLength(AGENT_NAMES_MAX)
    expect(out.agents.at(-1)).toEqual({
      name: "other",
      sessions: n - (AGENT_NAMES_MAX - 1),
      other: true,
    })
    expect(out.rows.every((r) => r.a < AGENT_NAMES_MAX)).toBe(true)
    expect(sum(out.rows)).toBe(sum(rows))
    expect(out.rows.filter((r) => r.a === AGENT_NAMES_MAX - 1)).toHaveLength(1)
  })

  test("agents folded into 'other' count a shared session once", () => {
    const n = AGENT_NAMES_MAX + 10
    const folded = AGENT_NAMES_MAX - 1
    const rows = Array.from({ length: n }, (_, a) => slice(0, 1000, a + 1, a))
    // Agents from index `folded` up are folded; the 11 of them share one session.
    const out = boundTotals(models(1), agentList(n), sessionSets(n, folded), rows)
    expect(out.agents.at(-1)).toEqual({ name: "other", sessions: 1, other: true })
  })

  test("a literal agent named other is not marked as overflow", () => {
    const agents = [{ name: "other", sessions: 1 }]
    const out = boundTotals(models(1), agents, sessionSets(1), [slice(0, 1000)])
    expect(out.agents).toEqual(agents)
    expect(out.agents[0]?.other).toBeUndefined()
  })

  test("a retained literal other stays distinct from the overflow entry", () => {
    const n = AGENT_NAMES_MAX + 1
    const agents = agentList(n)
    agents[0] = { name: "other", sessions: 1 }
    const out = boundTotals(
      models(1),
      agents,
      sessionSets(n),
      Array.from({ length: n }, (_, a) => slice(0, 1000, a + 1, a)),
    )
    expect(out.agents[0]).toMatchObject({ name: "other" })
    expect(out.agents[0]?.other).toBeUndefined()
    expect(out.agents.at(-1)).toMatchObject({ name: "other", other: true })
  })
})
