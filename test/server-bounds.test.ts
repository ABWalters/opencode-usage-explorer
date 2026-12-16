import { describe, expect, test } from "bun:test"
import { readSession } from "./session-kit.ts"
import { boundTotals } from "../src/server/totals-bounds.ts"
import type { ModelInfo } from "../src/wire/shared.ts"
import type { Slice } from "../src/wire/totals.ts"
import { MODELS_MAX } from "../src/wire/shared.ts"
import { SLICES_MAX } from "../src/wire/totals.ts"
import { validOutput } from "./contract-kit.ts"
import { totalsAt } from "./usage-kit.ts"
import { fixture, tokens } from "./server-fixture.ts"
import { DAY } from "../src/shared/time.ts"

const NOW = Date.UTC(2026, 10, 10, 15, 30)
const models = (n: number): ModelInfo[] =>
  Array.from({ length: n }, (_, i) => ({ key: `p/m${i}`, provider: "p", id: `m${i}` }))
const slice = (m: number, t: number, input = 1): Slice => ({
  m,
  t,
  input,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  cost: input / 10,
})

describe("totals bounds", () => {
  test("models past the limit fold into one 'other', keeping every total", () => {
    const rows = models(260).flatMap((_, m) => [slice(m, 1000, m + 1), slice(m, 2000, 2)])
    const out = boundTotals(models(260), rows)
    expect(out.models).toHaveLength(MODELS_MAX)
    expect(out.models.slice(0, MODELS_MAX - 1)).toEqual(models(260).slice(0, MODELS_MAX - 1))
    expect(out.models.at(-1)?.key).toBe("other/other")
    expect(out.rows.every((r) => r.m < MODELS_MAX)).toBe(true)
    const sum = (rs: Slice[]) => rs.reduce((n, r) => n + r.input, 0)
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
    const out = boundTotals(ms, rows)
    expect(out.rows.length).toBeLessThanOrEqual(SLICES_MAX)
    const first = out.rows[0]?.t as number
    expect(out.rows.filter((r) => r.t === first)).toHaveLength(ms.length)
    expect(out.rows.at(-1)?.t).toBe(199 * DAY)
  })

  test("a database with 230 models answers Totals inside the schema", async () => {
    const f = fixture([["s", "", "S", "", "0"]])
    for (let i = 0; i < 230; i++)
      f.msg("s", "assistant", NOW - 3 * DAY + i * 1000, {
        model: { id: `m${i}`, providerID: "p" },
        cost: 1,
        tokens: tokens(i + 1, 1),
        content: [],
      })
    const t = validOutput("totals", await totalsAt(f.db, NOW, "UTC")) as Awaited<
      ReturnType<typeof totalsAt>
    >
    expect(t.models).toHaveLength(MODELS_MAX)
    expect(t.models[0]?.key).toBe("p/m229")
  })
})

describe("session models bound", () => {
  test("a tree with more models than the limit shares the last entry", () => {
    const f = fixture([["root", "", "Root", "build", "0"]])
    for (let i = 0; i < 230; i++)
      f.msg("root", "assistant", 1000 + i, {
        model: { id: `m${i}`, providerID: "p" },
        cost: 1,
        tokens: tokens(1, 1),
        content: [],
      })
    const req = { id: "root", models: ["p/m5", "p/m0"] }
    const s = validOutput("session", readSession(f.db, req, new Map(), 1)) as ReturnType<
      typeof readSession
    >
    expect(s.models).toHaveLength(MODELS_MAX)
    expect(s.models.slice(0, 2).map((m) => m.key)).toEqual(["p/m5", "p/m0"])
    expect(s.models.at(-1)?.key).toBe("other/other")
    expect(s.detail?.model).toBeLessThan(MODELS_MAX)
  })
})
