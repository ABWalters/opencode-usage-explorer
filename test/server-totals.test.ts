import { describe, expect, test } from "bun:test"
import { totalsAt } from "./usage-kit.ts"
import { fixture, opus, small, tokens } from "./server-fixture.ts"

describe("readTotals", () => {
  // 10 Nov 2026, 15:30 UTC.
  const NOW = Date.UTC(2026, 10, 10, 15, 30)
  const at = (month: number, day: number, hour: number, minute = 0) =>
    Date.UTC(2026, month, day, hour, minute)

  function usage() {
    const f = fixture([["s1", "", "One", "build", "0"]])
    f.db.run("UPDATE session_v2 SET parent_id = NULL")
    f.msg("s1", "assistant", at(9, 31, 18, 0), { model: opus, cost: 1, tokens: tokens(1, 1) }) // 31 Oct 23:30 in Kolkata
    f.msg("s1", "assistant", at(9, 31, 19, 0), {
      model: { ...opus, variant: "low" },
      cost: 2,
      tokens: tokens(2, 2),
    }) // 1 Nov 00:30 in Kolkata
    f.msg("s1", "assistant", at(10, 9, 12, 5), { model: opus, cost: 4, tokens: tokens(3, 3) }) // yesterday, hourly
    f.msg("s1", "assistant", at(10, 9, 12, 50), { model: opus, cost: 8, tokens: tokens(4, 4) })
    f.msg("s1", "assistant", at(10, 10, 9, 0), { model: small, cost: 16, tokens: tokens(5, 5) }) // today, hourly
    f.msg("s1", "assistant", at(10, 10, 9, 10), { model: opus, content: [] }) // no tokens
    f.msg("s1", "user", at(10, 10, 9, 20), { text: "hi" })
    return f.db
  }

  test("days before yesterday are daily, yesterday and today hourly, variants folded, largest model first", async () => {
    const t = await totalsAt(usage(), NOW, "UTC")
    expect(t.now).toBe(NOW)
    expect(t.models.map((m) => m.key)).toEqual(["anthropic/opus", "openai/small"])
    expect(t.models[0]).toMatchObject({ provider: "anthropic", id: "opus" })
    expect(t.rows.map((r) => [r.t, r.m, r.cost])).toEqual([
      [at(9, 31, 0), 0, 3], // both 31 Oct messages, folded into the UTC day
      [at(10, 9, 12), 0, 12],
      [at(10, 10, 9), 1, 16],
    ])
    expect(t.rows[1]).toMatchObject({
      input: 7,
      output: 7,
      reasoning: 2,
      cacheRead: 20,
      cacheWrite: 4,
    })
  })

  test("days follow the viewer's zone, including half-hour offsets", async () => {
    const t = await totalsAt(usage(), NOW, "Asia/Kolkata")
    // Local midnights: 31 Oct 00:00 IST = 30 Oct 18:30Z, 1 Nov 00:00 IST = 31 Oct 18:30Z.
    expect(t.rows.filter((r) => r.t < at(10, 9, 0)).map((r) => [r.t, r.cost])).toEqual([
      [at(9, 30, 18, 30), 1],
      [at(9, 31, 18, 30), 2],
    ])
  })

  test("messages after now are left out", async () => {
    const t = await totalsAt(usage(), at(9, 31, 18, 30), "UTC")
    expect(t.rows.reduce((n, r) => n + r.cost, 0)).toBe(1)
  })
})
