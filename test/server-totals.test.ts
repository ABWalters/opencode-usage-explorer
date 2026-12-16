import { describe, expect, test } from "bun:test"
import { totalsAt } from "./usage-kit.ts"
import { fixture, opus, small, tokens } from "./server-fixture.ts"

describe("readTotals", () => {
  const at = (month: number, day: number, hour: number, minute = 0) =>
    Date.UTC(2026, month, day, hour, minute)
  // The whole fixture: 31 Oct to 10 Nov 2026, well inside 30 days.
  const FROM = at(9, 31, 0)
  const TO = at(10, 10, 23, 59)

  function usage() {
    const f = fixture([["s1", "", "One", "build", "0"]])
    f.msg("s1", "assistant", at(9, 31, 18, 0), { model: opus, cost: 1, tokens: tokens(1, 1) }) // 31 Oct 23:30 in Kolkata
    f.msg("s1", "assistant", at(9, 31, 19, 0), {
      model: { ...opus, variant: "low" },
      cost: 2,
      tokens: tokens(2, 2),
    }) // 1 Nov 00:30 in Kolkata
    f.msg("s1", "assistant", at(10, 9, 12, 5), { model: opus, cost: 4, tokens: tokens(3, 3) })
    f.msg("s1", "assistant", at(10, 9, 12, 50), { model: opus, cost: 8, tokens: tokens(4, 4) })
    f.msg("s1", "assistant", at(10, 10, 9, 0), { model: small, cost: 16, tokens: tokens(5, 5) })
    f.msg("s1", "assistant", at(10, 10, 9, 10), { model: opus, content: [] }) // no tokens
    f.msg("s1", "user", at(10, 10, 9, 20), { text: "hi" })
    return f.db
  }

  test("day bars: one row per model per UTC day, variants folded, largest model first", async () => {
    const t = await totalsAt(usage(), { tz: "UTC", from: FROM, to: TO, bar: "day" })
    expect(t.models.map((m) => m.key)).toEqual(["anthropic/opus", "openai/small"])
    expect(t.models[0]).toMatchObject({ provider: "anthropic", id: "opus" })
    expect(t.rows.map((r) => [r.t, r.m, r.cost])).toEqual([
      [at(9, 31, 0), 0, 3], // both 31 Oct messages, folded into the UTC day
      [at(10, 9, 0), 0, 12],
      [at(10, 10, 0), 1, 16],
    ])
    expect(t.rows[1]).toMatchObject({
      input: 7,
      output: 7,
      reasoning: 2,
      cacheRead: 20,
      cacheWrite: 4,
    })
  })

  test("hour bars: one row per model per UTC hour", async () => {
    const t = await totalsAt(usage(), { tz: "UTC", from: FROM, to: TO, bar: "hour" })
    expect(t.rows.map((r) => [r.t, r.m, r.cost])).toEqual([
      [at(9, 31, 18), 0, 1],
      [at(9, 31, 19), 0, 2],
      [at(10, 9, 12), 0, 12],
      [at(10, 10, 9), 1, 16],
    ])
  })

  test("day bars follow the viewer's zone, including half-hour offsets", async () => {
    const t = await totalsAt(usage(), { tz: "Asia/Kolkata", from: FROM, to: TO, bar: "day" })
    // Local midnights (IST is 18:30Z the day before): 31 Oct, 1 Nov, 9 Nov, 10 Nov.
    expect(t.rows.map((r) => [r.t, r.cost])).toEqual([
      [at(9, 30, 18, 30), 1],
      [at(9, 31, 18, 30), 2],
      [at(10, 8, 18, 30), 12],
      [at(10, 9, 18, 30), 16],
    ])
  })

  test("hour bars in a half-hour zone start on the local hour, which is :30 UTC", async () => {
    const t = await totalsAt(usage(), { tz: "Asia/Kolkata", from: FROM, to: TO, bar: "hour" })
    // 23:30 IST falls in the 23:00 IST hour (17:30Z); 00:30 IST in the 00:00 IST hour (18:30Z).
    expect(t.rows.filter((r) => r.t < at(10, 9, 0)).map((r) => [r.t, r.cost])).toEqual([
      [at(9, 31, 17, 30), 1],
      [at(9, 31, 18, 30), 2],
    ])
  })

  test("only messages with a time in [from, to] count", async () => {
    // Starts after the 18:00 message and before the 19:00 one; ends before the 10 Oct message.
    const t = await totalsAt(usage(), {
      tz: "UTC",
      from: at(9, 31, 18, 30),
      to: at(10, 9, 23, 59),
      bar: "day",
    })
    expect(t.rows.reduce((n, r) => n + r.cost, 0)).toBe(2 + 12)
  })
})
