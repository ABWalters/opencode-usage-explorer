import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { dayFile } from "../src/server/db/day-cache.ts"
import { readQuarterModels } from "../src/server/db/readers/totals.ts"
import { DAY, MINUTE } from "../src/shared/time.ts"
import { type Range, usageSlices } from "../src/server/db/usage-days.ts"
import { createUsage } from "../src/server/usage.ts"
import { fixture, opus, tokens } from "./server-fixture.ts"

// Temp folders only: neither the real cache nor the real OpenCode database is touched.
const dir = mkdtempSync(join(tmpdir(), "token-usage-cache-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** 10 Nov 2026, 15:30 UTC: the live window is 8, 9 and 10 Nov. */
const NOW = Date.UTC(2026, 10, 10, 15, 30)
const at = (month: number, day: number, hour: number) => Date.UTC(2026, month - 1, day, hour)
const CLOSED = ["2026-10-31", "2026-11-05", "2026-11-07"]

let count = 0
function setup(days: [number, number, number][] = []) {
  const path = join(dir, `db${++count}.db`)
  const cache = { root: join(dir, `cache${count}`), enabled: true }
  const f = fixture([["s1", "", "One", "build", "0"]], path)
  f.db.run("UPDATE session_v2 SET parent_id = NULL")
  const add = (t: number, n: number) =>
    f.msg("s1", "assistant", t, { model: opus, cost: 1, tokens: tokens(n, 0) })
  for (const [m, d, h] of days) add(at(m, d, h), 1)
  const range = (extra: Partial<Range> = {}): Range => ({
    from: NOW - 40 * DAY,
    to: NOW,
    serverNow: NOW,
    cache,
    ...extra,
  })
  const files = () => {
    const folder = join(cache.root, "v1")
    return existsSync(folder)
      ? readdirSync(join(folder, readdirSync(folder)[0] as string)).sort()
      : []
  }
  const file = (day: string) => dayFile(cache, path, day)
  return { f, add, range, files, file, cache, path }
}
const base: [number, number, number][] = [
  [10, 31, 9],
  [11, 5, 12],
  [11, 7, 12],
  [11, 9, 10], // live
  [11, 10, 9], // live
]
const total = (rows: { input: number }[]) => rows.reduce((n, r) => n + r.input, 0)

describe("the closed-day cache", () => {
  test("a missing closed day is read and written; the live days are not", async () => {
    const s = setup(base)
    expect(total(await readQuarterModels(s.f.db, s.range()))).toBe(5)
    expect(s.files()).toEqual(CLOSED.map((d) => `${d}.json`))
    const saved = readFileSync(s.file("2026-11-05"), "utf8")
    expect(JSON.parse(saved)).toMatchObject({ v: 1, day: "2026-11-05", check: { n: 1 } })
    expect(saved).not.toContain("One") // no titles, text or tool input
  })

  test("a day whose check value matches is answered from its file", async () => {
    const s = setup(base)
    await readQuarterModels(s.f.db, s.range())
    const body = JSON.parse(readFileSync(s.file("2026-11-05"), "utf8"))
    body.rows[0][3] = 40 // the input tokens of the one row
    writeFileSync(s.file("2026-11-05"), JSON.stringify(body))
    expect(total(await readQuarterModels(s.f.db, s.range()))).toBe(44)
  })

  test("a day whose check value changed is read again and its file replaced", async () => {
    const s = setup(base)
    await readQuarterModels(s.f.db, s.range())
    s.add(at(11, 5, 13), 10) // a late write into a closed day
    expect(total(await readQuarterModels(s.f.db, s.range()))).toBe(15)
    expect(JSON.parse(readFileSync(s.file("2026-11-05"), "utf8")).check.n).toBe(2)
    s.f.db.run("DELETE FROM session_message WHERE time_created = ?", [at(11, 5, 13)])
    expect(total(await readQuarterModels(s.f.db, s.range()))).toBe(5)
  })

  test("a malformed or unreadable file counts as missing", async () => {
    const s = setup(base)
    await readQuarterModels(s.f.db, s.range())
    writeFileSync(s.file("2026-11-05"), "{ not json")
    writeFileSync(s.file("2026-11-07"), JSON.stringify({ v: 1, day: "2026-11-07", rows: 3 }))
    rmSync(s.file("2026-10-31"))
    expect(total(await readQuarterModels(s.f.db, s.range()))).toBe(5)
    expect(JSON.parse(readFileSync(s.file("2026-11-05"), "utf8")).check.n).toBe(1)
    expect(s.files()).toEqual(CLOSED.map((d) => `${d}.json`))
  })

  test("a deleted cache folder is rebuilt", async () => {
    const s = setup(base)
    await readQuarterModels(s.f.db, s.range())
    rmSync(s.cache.root, { recursive: true, force: true })
    expect(total(await readQuarterModels(s.f.db, s.range()))).toBe(5)
    expect(s.files()).toEqual(CLOSED.map((d) => `${d}.json`))
  })

  test("with the cache off every day is read and nothing is written", async () => {
    const s = setup(base)
    const rows = await readQuarterModels(s.f.db, s.range({ cache: { ...s.cache, enabled: false } }))
    expect(total(rows)).toBe(5)
    expect(existsSync(s.cache.root)).toBe(false)
  })

  test("a quarter cut by the range edge is read live, not taken whole from a file", async () => {
    const s = setup(base)
    s.add(at(11, 5, 12) + 20 * MINUTE, 100) // 12:20, in the quarter after the 12:00 message
    await readQuarterModels(s.f.db, s.range())
    const from = at(11, 5, 12) + 1 // 12:00:00.001: cuts the 12:00 message's quarter
    expect(total(await readQuarterModels(s.f.db, s.range({ from, to: at(11, 5, 13) })))).toBe(100)
  })

  test("the days not ready in time answer warming and the fill carries on", async () => {
    const days: [number, number, number][] = [2, 3, 4, 5, 6].map((d) => [10, d, 9])
    const s = setup(days)
    const cache = { ...s.cache, warmMs: 0 }
    const warm = await usageSlices(s.f.db, s.range({ cache })).catch((e) => e)
    expect(warm).toMatchObject({ code: "warming" })
    expect(warm.message).toMatch(/^Reading usage history for the first time: \d of 5 days$/)
    const rows = await usageSlices(s.f.db, s.range({ cache: { ...s.cache, warmMs: 10_000 } }))
    expect(rows).toHaveLength(5)
    expect(s.files()).toHaveLength(5)
  })
})

describe("the live window follows the server's clock", () => {
  test("a viewer clock days ahead does not freeze messages still in flight", async () => {
    const s = setup(base)
    s.f.db.close()
    const u = createUsage({
      path: s.path,
      cache: s.cache,
      listModels: async () => [],
      now: () => NOW,
    })
    const viewer = NOW + 3 * DAY
    const first = await u.totals({ tz: "UTC", now: viewer })
    // The message in the live window finishes: its usage changes in place, same message count.
    const { Database } = await import("bun:sqlite")
    const db = new Database(s.path)
    db.run(
      "UPDATE session_message SET data = json_set(data, '$.tokens.input', 500) WHERE time_created = ?",
      [at(11, 10, 9)],
    )
    db.close()
    const second = await u.totals({ tz: "UTC", now: viewer })
    const sum = (t: typeof first) => t.rows.reduce((n, r) => n + r.input, 0)
    expect(sum(second)).toBe(sum(first) + 499)
    u.close()
  })
})

describe("the cache never serves stale answers", () => {
  const open = (s: ReturnType<typeof setup>) => {
    s.f.db.close()
    return createUsage({
      path: s.path,
      cache: s.cache,
      listModels: async () => [],
      now: () => NOW,
    })
  }
  const edit = async (s: ReturnType<typeof setup>, sql: string, ...args: (string | number)[]) => {
    const { Database } = await import("bun:sqlite")
    const db = new Database(s.path)
    db.run(sql, args)
    db.close()
  }
  const sessionsReq = { from: NOW - 40 * DAY, to: NOW, models: [], limit: 10 }
  const costs = async (u: ReturnType<typeof createUsage>) =>
    Object.fromEntries((await u.sessions(sessionsReq)).sessions.map((x) => [x.id, x.cost]))

  function twoSessions() {
    const s = setup()
    s.f.db.run("INSERT INTO session_v2 VALUES ('s2', NULL, NULL, 'Two', 'build', 0)")
    s.f.msg("s1", "assistant", at(11, 5, 12), { model: opus, cost: 1, tokens: tokens(1, 0) })
    s.f.msg("s2", "assistant", at(11, 5, 13), { model: opus, cost: 2, tokens: tokens(1, 0) })
    return s
  }

  test("a session's messages deleted on a closed day disappear from the next answer", async () => {
    const s = twoSessions()
    const u = open(s)
    expect(await costs(u)).toEqual({ s1: 1, s2: 2 })
    await edit(s, "DELETE FROM session_message WHERE session_id = 's2'")
    expect(await costs(u)).toEqual({ s1: 1 })
    u.close()
  })

  test("a message added late to a closed day shows in the next answer", async () => {
    const s = twoSessions()
    const u = open(s)
    expect(await costs(u)).toEqual({ s1: 1, s2: 2 })
    await edit(
      s,
      "INSERT INTO session_message VALUES ('late', 's1', 'assistant', ?, ?, ?)",
      at(11, 5, 14),
      at(11, 5, 14),
      JSON.stringify({ model: opus, cost: 4, tokens: tokens(1, 0) }),
    )
    expect(await costs(u)).toEqual({ s1: 5, s2: 2 })
    u.close()
  })

  test("a session moved to another root is rolled into it, though its day is cached", async () => {
    const s = twoSessions()
    const u = open(s)
    expect(await costs(u)).toEqual({ s1: 1, s2: 2 })
    await edit(s, "UPDATE session_v2 SET parent_id = 's1' WHERE id = 's2'")
    expect(await costs(u)).toEqual({ s1: 3 })
    u.close()
  })

  test("two writers filling the same day at once leave one good file and agree", async () => {
    const s = twoSessions()
    const second = createUsage({
      path: s.path,
      cache: s.cache,
      listModels: async () => [],
      now: () => NOW,
    })
    const first = open(s)
    const [a, b] = await Promise.all([costs(first), costs(second)])
    expect(a).toEqual({ s1: 1, s2: 2 })
    expect(b).toEqual(a)
    expect(s.files()).toEqual(["2026-11-05.json"])
    expect(JSON.parse(readFileSync(s.file("2026-11-05"), "utf8")).check.n).toBe(2)
    expect(await costs(first)).toEqual(a) // answered from the file
    first.close()
    second.close()
  })
})
