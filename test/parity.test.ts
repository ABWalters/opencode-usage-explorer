import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { zoneOf } from "../src/model/zone.ts"
import { createUsage } from "../src/server/usage.ts"
import type { Totals } from "../src/types.ts"
import { fixture, opus } from "./server-fixture.ts"
import { MODEL_KEYS, parityFixture, utc } from "./parity-kit.ts"
import { HOUR } from "../src/shared/time.ts"

/**
 * Parity: what the readers answer on a fixed fixture, kept in `fixtures/parity.json`. Regenerate
 * with `PARITY_UPDATE=1 bun test test/parity.test.ts` and read the diff before committing it.
 * The two cases marked HAND-WRITTEN do not come from that file: they state the spec.
 */
const FILE = join(import.meta.dir, "fixtures", "parity.json")
const dir = mkdtempSync(join(tmpdir(), "token-usage-parity-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const dbPath = join(dir, "opencode.db")
parityFixture(dbPath)

/** The readers as the RPC exposes them, on a clock that stands still. */
function usageAt(path: string, now: number) {
  return createUsage({
    path,
    now: () => now,
    cache: { root: join(dir, "cache"), enabled: true },
    listModels: async () => [],
  })
}

type Case = { tz: string; now: number }
const TOTALS: Case[] = [
  { tz: "UTC", now: utc(3, 29, 14, 20) },
  { tz: "Europe/Berlin", now: utc(3, 29, 14, 20) }, // clocks go forward that day
  { tz: "Asia/Kolkata", now: utc(3, 29, 14, 20) },
  { tz: "Asia/Kathmandu", now: utc(3, 29, 14, 20) },
  { tz: "America/New_York", now: utc(3, 8, 20, 20) }, // clocks go forward that day
  { tz: "America/New_York", now: utc(11, 1, 15, 10) }, // clocks go back that day
  { tz: "Europe/Berlin", now: utc(10, 25, 13, 0) }, // clocks go back that day
]
const WHOLE_HOURS = (tz: string) => !["Asia/Kolkata", "Asia/Kathmandu"].includes(tz)

/**
 * Totals as stored. In a :30 or :45 zone today's hourly buckets are wrong (see the HAND-WRITTEN
 * test below), so only their sums are kept there.
 */
function totalsView(t: Totals, tz: string) {
  if (WHOLE_HOURS(tz)) return t
  // Today's code puts the first hour of the hourly window just before its start; keep an hour of slack.
  const from = zoneOf(tz).dayStart(zoneOf(tz).dayStart(t.now) - 1) - HOUR
  const sum = (key: "input" | "output" | "reasoning" | "cacheRead" | "cacheWrite" | "cost") =>
    Math.round(t.rows.filter((r) => r.t >= from).reduce((n, r) => n + r[key], 0) * 1e6) / 1e6
  return {
    ...t,
    rows: t.rows.filter((r) => r.t < from),
    hourlySum: ["input", "output", "reasoning", "cacheRead", "cacheWrite", "cost"].map((k) =>
      sum(k as "input"),
    ),
  }
}

const SESSIONS = [
  { name: "march", from: utc(3, 1), to: utc(3, 31, 23, 59), models: MODEL_KEYS, limit: 3 },
  // Edges in the middle of a quarter hour.
  {
    name: "cut",
    from: utc(3, 28, 12, 7) + 30_000,
    to: utc(3, 29, 18, 22),
    models: MODEL_KEYS,
    limit: 5,
  },
  {
    name: "model",
    from: utc(3, 1),
    to: utc(11, 3),
    models: MODEL_KEYS,
    model: "google/gem",
    limit: 5,
  },
  { name: "autumn", from: utc(10, 24), to: utc(11, 2, 23), models: [], limit: 50 },
]

async function compute() {
  const out: Record<string, unknown> = {}
  const u = usageAt(dbPath, utc(3, 29, 14, 20))
  for (const c of TOTALS) {
    const t = await usageAt(dbPath, c.now).totals({ tz: c.tz, now: c.now })
    out[`totals ${c.tz} ${new Date(c.now).toISOString()}`] = totalsView(t, c.tz)
  }
  for (const { name, ...req } of SESSIONS) out[`sessions ${name}`] = await u.sessions(req)
  out["session r1"] = await u.session({ id: "r1", models: MODEL_KEYS })
  out["session r3 no models"] = await u.session({ id: "r3", models: [] })
  const day = { id: "r1", models: MODEL_KEYS, from: utc(3, 28, 22), to: utc(3, 29, 22) }
  out["sessionDay r1"] = await u.sessionDay(day)
  out["toolCalls r1"] = await u.toolCalls({ id: "r1" })
  const page = { id: "r1", sort: "newest" as const, offset: 0, limit: 10 }
  out["toolCallList r1"] = await u.toolCallList(page)
  out["toolCallList r1 shell"] = await u.toolCallList({ ...page, tool: "shell", sort: "slowest" })
  return JSON.parse(JSON.stringify(out), round) as Record<string, unknown>
}

/** Sums of costs differ in the last digits with the order of addition; compare to 9 places. */
const round = (_key: string, v: unknown) => (typeof v === "number" ? Math.round(v * 1e9) / 1e9 : v)

describe("parity with the stored readers' output", async () => {
  const got = await compute()
  if (process.env.PARITY_UPDATE || !existsSync(FILE))
    writeFileSync(FILE, `${JSON.stringify(got, null, 1)}\n`)
  const want = JSON.parse(readFileSync(FILE, "utf8"), round) as Record<string, unknown>

  test("a second pass, answered from the cache files, is the same", async () => {
    expect(await compute()).toEqual(got)
  })

  test("the stored cases are the cases computed", () => {
    expect(Object.keys(got)).toEqual(Object.keys(want))
  })
  for (const key of Object.keys(want))
    test(key, () => {
      expect(got[key]).toEqual(want[key] as never)
    })
})

describe("hourly buckets follow the viewer's zone (HAND-WRITTEN expected values)", () => {
  // Messages at 07:10Z and 07:40Z today. Kolkata is +5:30: 12:40 and 13:10 local, so the buckets
  // start at local 12:00 = 06:30Z and local 13:00 = 07:30Z. Kathmandu is +5:45: 12:55 and 13:25
  // local, so the buckets start at 06:15Z and 07:15Z. Today's code floors UTC time instead.
  const now = utc(6, 10, 9, 0)
  const path = join(dir, "hourly.db")
  const f = fixture([["s", "", "S", "build", "0"]], path)
  f.db.run("UPDATE session_v2 SET parent_id = NULL")
  const data = {
    model: opus,
    cost: 1,
    tokens: { input: 1, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  }
  f.msg("s", "assistant", utc(6, 10, 7, 10), data)
  f.msg("s", "assistant", utc(6, 10, 7, 40), data)
  f.db.close()
  const buckets = async (tz: string) =>
    (await usageAt(path, now).totals({ tz, now })).rows.map((r) => r.t)

  test("Asia/Kolkata (+5:30)", async () => {
    expect(await buckets("Asia/Kolkata")).toEqual([utc(6, 10, 6, 30), utc(6, 10, 7, 30)])
  })
  test("Asia/Kathmandu (+5:45)", async () => {
    expect(await buckets("Asia/Kathmandu")).toEqual([utc(6, 10, 6, 15), utc(6, 10, 7, 15)])
  })
})
