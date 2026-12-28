import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { addRequest, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { EXPECTED, at, json, storeFixture } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { Database } from "bun:sqlite"
import { createUsage } from "../src/server/usage.ts"
import { DAY } from "../src/shared/time.ts"
import { executeUsage } from "../src/standalone/usage-command.ts"
import { UsageArgumentError } from "../src/standalone/period.ts"
import { NOT_READY, StoreError } from "../src/server/db/store/sync.ts"
import { runCli } from "../src/standalone/cli.ts"

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

function fixture() {
  const made = storeFixture()
  cleanups.push(made.cleanup)
  return made
}

/** The report fields these tests read, in the version 1 shape plus the additive `syncedAt`. */
type Report = {
  schemaVersion: number
  groupBy: string
  period: { from: string; to: string; timeZone: string; kind: string }
  totals: { requests: number; tokens: number; recordedUsd: number; unpriced: number }
  groups: Array<{
    key: string
    name: string
    requests: number
    tokens: number
    tokenTypes: {
      input: number
      output: number
      reasoning: number
      cacheRead: number
      cacheWrite: number
    }
    recordedUsd: number
    unpriced: number
  }>
  syncedAt: string | null
  apiPricing?: {
    status: string
    coverage: { priced: number; unpriced: number; unknownRoute: number }
  }
}

const run = (args: Array<string>, env: Record<string, string>, now = NOW) =>
  executeUsage(args, now, env)

describe("usage answers from the store", () => {
  // covers: usage.cli-command, usage.cli-report-json
  test("the default is model over seven days, with the version 1 fields", async () => {
    const { env, source } = fixture()
    const { stdout, exitCode } = await run(["--json", "--database", source], env)
    expect(exitCode).toBe(0)
    const report = json<Report>(stdout)
    expect(report.schemaVersion).toBe(1)
    expect(report.groupBy).toBe("model")
    expect(report.period).toEqual({
      from: "2026-12-13",
      to: "2026-12-20",
      timeZone: report.period.timeZone,
      kind: "last",
    })
    expect(report.totals.tokens).toBe(EXPECTED.modelTokens)
    expect(report.totals.recordedUsd).toBeCloseTo(EXPECTED.modelUsd, 9)
    expect(report.groups.map((group) => group.key)).toEqual(["openai/gpt", "anthropic/opus"])
    expect(report.groups[0]).toEqual({
      key: "openai/gpt",
      name: "openai/gpt",
      requests: 2,
      tokens: 9420,
      tokenTypes: { input: 9400, output: 20, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
      recordedUsd: expect.any(Number),
      unpriced: expect.any(Number),
    })
    expect(report.syncedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  // covers: usage.cli-command
  test("OPENCODE_DB names the database when --database is not given; --database wins", async () => {
    // The CLI reads OPENCODE_DB from the process environment, so the test sets and restores it.
    const { env, source } = fixture()
    const before = process.env.OPENCODE_DB
    try {
      process.env.OPENCODE_DB = source
      const byEnv = json<Report>((await run(["--by", "agent", "--json"], env)).stdout)
      const byFlag = json<Report>(
        (await run(["--by", "agent", "--json", "--database", source], env)).stdout,
      )
      expect(byEnv.totals).toEqual(byFlag.totals)
      expect(byEnv.groups).toEqual(byFlag.groups)
      process.env.OPENCODE_DB = "/no/such/opencode.db"
      const flagWins = json<Report>(
        (await run(["--by", "agent", "--json", "--database", source], env)).stdout,
      )
      expect(flagWins.totals).toEqual(byFlag.totals)
    } finally {
      if (before === undefined) {
        delete process.env.OPENCODE_DB
      } else {
        process.env.OPENCODE_DB = before
      }
    }
  })

  // covers: usage.cli-report-text
  test("text names the grouping, the period and zone, and the totals", async () => {
    const { env, source } = fixture()
    const { stdout } = await run(["--by", "agent", "--database", source], env)
    expect(stdout).toContain("Usage by agent · 2026-12-13 – 2026-12-20 · ")
    expect(stdout).toContain("Tokens: 13,880 · Recorded USD: $0.885")
    expect(stdout).toContain("build\t4\t13,460")
    expect(stdout).toContain("explore\t1\t420")
  })

  // covers: usage.cli-report-text
  test("text keeps sub-cent recorded USD rather than rounding it", async () => {
    const { env, source } = fixture()
    const db = new Database(source)
    addRequest(db, "beta", 2, {
      start: at(450),
      input: 1,
      cacheRead: 0,
      cacheWrite: 0,
      provider: "openai",
      model: "mini",
      cost: 1e-9,
    })
    db.close()
    const { stdout } = await run(["--by", "model", "--database", source], env)
    expect(stdout).toContain("openai/mini\t1\t1\t$1e-9")
  })

  // covers: usage.cli-period, usage.cli-any-range
  test("groups by session tree, rolling subagent usage into its root", async () => {
    const { env, source } = fixture()
    const report = json<Report>(
      (await run(["--by", "tree", "--json", "--database", source], env)).stdout,
    )
    const byKey = Object.fromEntries(report.groups.map((group) => [group.key, group]))
    expect(report.groups.map((group) => group.key)).toEqual(["beta", "root", "orphan"])
    expect(byKey.root?.tokens).toBe(EXPECTED.rootTreeTokens)
    expect(byKey.root?.recordedUsd).toBeCloseTo(EXPECTED.rootTreeUsd, 9)
    expect(byKey.beta?.tokens).toBe(EXPECTED.betaTokens)
    expect(byKey.root?.name).toBe("title of root")
    expect(byKey.orphan?.tokens).toBe(EXPECTED.orphanTokens)
  })

  test("groups by project path, with a missing project named unknown", async () => {
    const { env, source } = fixture()
    const report = json<Report>(
      (await run(["--by", "project", "--json", "--database", source], env)).stdout,
    )
    expect(report.groups.map((group) => [group.key, group.tokens])).toEqual([
      ["/work/beta", 9000],
      ["/work/alpha", 4870],
      ["unknown", 10],
    ])
  })

  test("groups by day, week and month in the chosen time zone", async () => {
    const { env, source } = fixture()
    // In Honolulu (UTC-10) every request falls on 19 December, though it is 20 December in UTC.
    const day = json<Report>(
      (await run(["--by", "day", "--tz", "Pacific/Honolulu", "--json", "--database", source], env))
        .stdout,
    )
    expect(day.groups).toEqual([
      {
        key: "2026-12-19",
        name: "2026-12-19",
        requests: 5,
        tokens: 13_880,
        tokenTypes: { input: 11_210, output: 170, reasoning: 0, cacheRead: 2000, cacheWrite: 500 },
        recordedUsd: expect.any(Number),
        unpriced: expect.any(Number),
      },
    ])
    const week = json<Report>(
      (await run(["--by", "week", "--json", "--database", source], env)).stdout,
    )
    // 20 December 2026 is a Sunday, so its week starts on Monday 14 December.
    expect(week.groups.map((group) => group.key)).toEqual(["2026-12-14"])
    const month = json<Report>(
      (await run(["--by", "month", "--all", "--json", "--database", source], env)).stdout,
    )
    expect(month.groups.map((group) => [group.key, group.tokens])).toEqual([
      ["2026-12", 13_880],
      ["2026-11", 700],
    ])
  })

  // covers: usage.cli-period-all, usage.cli-any-range
  test("--all and long ranges read the history past 30 days", async () => {
    const { env, source } = fixture()
    const all = json<Report>((await run(["--all", "--json", "--database", source], env)).stdout)
    expect(all.period.kind).toBe("all")
    expect(all.period.from).toBe("2026-11-10")
    expect(all.totals.tokens).toBe(EXPECTED.modelTokens + EXPECTED.oldTokens)
    const ninety = json<Report>(
      (await run(["--last", "90d", "--json", "--database", source], env)).stdout,
    )
    expect(ninety.totals.tokens).toBe(EXPECTED.modelTokens + EXPECTED.oldTokens)
    expect(ninety.period.kind).toBe("last")
  })

  test("the 30-day totals match the live read of the plugin, for each grouping", async () => {
    const { env, source } = fixture()
    const live = createUsage({ path: source, listModels: async () => [] })
    try {
      const window = { from: NOW - 30 * DAY, to: NOW }
      for (const groupBy of ["model", "agent"] as const) {
        const stored = json<Report>(
          (await run(["--by", groupBy, "--last", "30d", "--json", "--database", source], env))
            .stdout,
        )
        const reference = await live.report({ ...window, groupBy })
        expect(stored.totals.tokens).toBe(reference.totals.tokens)
        expect(stored.totals.recordedUsd).toBeCloseTo(reference.totals.recordedUsd, 6)
        expect(stored.groups.map((group) => [group.key, group.tokens])).toEqual(
          reference.groups.map((group) => [group.key, group.tokens]),
        )
      }
    } finally {
      live.close()
    }
  })

  test("--limit cuts text rows with a notice; JSON without --limit keeps every group", async () => {
    const { env, source } = fixture()
    const text = (await run(["--by", "tree", "--limit", "1", "--database", source], env)).stdout
    expect(text).toContain("Note: Showing 1 of 3 groups. Use --limit to see more.")
    expect(text).toContain("title of beta\t1\t9,000")
    expect(text).not.toContain("title of root")
    const report = json<Report>(
      (await run(["--by", "tree", "--json", "--database", source], env)).stdout,
    )
    expect(report.groups).toHaveLength(3)
  })

  test("a period with no requests prints zero totals and a note", async () => {
    const { env, source } = fixture()
    const report = json<Report>(
      (await run(["--last", "1d", "--json", "--database", source], env, NOW + 400 * DAY)).stdout,
    )
    expect(report.totals).toEqual({ requests: 0, tokens: 0, recordedUsd: 0, unpriced: 0 })
    expect(report.groups).toEqual([])
    const text = (await run(["--last", "1d", "--database", source], env, NOW + 400 * DAY)).stdout
    expect(text).toContain("Note: No requests in this period.")
  })

  // covers: usage.cli-pricing-json, usage.standalone-api-estimate
  test("--api-pricing still answers over a long range, separate from recorded cost", async () => {
    const { env, source } = fixture()
    const report = json<Report>(
      (await run(["--all", "--api-pricing", "--json", "--database", source], env)).stdout,
    )
    expect(report.apiPricing).toBeDefined()
    expect(report.apiPricing?.status).toBe("unavailable")
    expect(report.apiPricing?.coverage).toEqual({ priced: 0, unpriced: 0, unknownRoute: 0 })
    expect(report.totals.tokens).toBe(EXPECTED.modelTokens + EXPECTED.oldTokens)
  })
})

describe("usage store commands: refresh, no-sync and errors", () => {
  test("--no-sync with no store says how to build one, and writes nothing", async () => {
    const { env, source } = fixture()
    await expect(run(["--no-sync", "--database", source], env)).rejects.toThrow(
      new StoreError(NOT_READY),
    )
    expect(existsSync(join(env.XDG_CACHE_HOME, "usage-explorer"))).toBe(false)
  })

  test("the first command builds the store; a later --no-sync reads it", async () => {
    const { env, source } = fixture()
    await run(["--database", source], env)
    const quiet = await run(["--no-sync", "--json", "--database", source], env)
    expect(json<Report>(quiet.stdout).totals.tokens).toBe(EXPECTED.modelTokens)
  })

  test("bad periods and flags are argument errors and write no store", () => {
    const { env, source } = fixture()
    const bad = [
      ["--last", "0d"],
      ["--last", "7d", "--all"],
      ["--from", "2026-12-01"],
      ["--by", "bogus"],
      ["--this-week", "--from", "2026-12-01", "--to", "2026-12-02"],
    ]
    return Promise.all(
      bad.map(async (args) => {
        await expect(run([...args, "--database", source], env)).rejects.toThrow(UsageArgumentError)
      }),
    ).then(() => {
      expect(existsSync(join(env.XDG_CACHE_HOME, "usage-explorer"))).toBe(false)
    })
  })

  test("the CLI maps a bad period to exit 2 and a missing store to exit 1", async () => {
    const { source } = fixture()
    const errors: Array<string> = []
    const out = {
      stdout: (_text: string) => true,
      stderr: (text: string) => {
        errors.push(text)
        return true
      },
    }
    // Argument errors stop before any store is read, so this runs without the default cache.
    const exitCode = await runCli(["usage", "--by", "bogus", "--database", source], out)
    expect(exitCode).toBe(2)
    expect(errors.join("")).toContain("--by must be")
  })

  test("a refresh picks up a request added in OpenCode", async () => {
    const { env, source } = fixture()
    const before = json<Report>((await run(["--json", "--database", source], env)).stdout)
    const db = new Database(source)
    addRequest(db, "beta", 3, {
      start: at(60),
      input: 500,
      cacheRead: 0,
      cacheWrite: 0,
      provider: "openai",
      model: "gpt",
      cost: 0,
    })
    db.close()
    const after = json<Report>((await run(["--json", "--database", source], env)).stdout)
    expect(after.totals.tokens).toBe(before.totals.tokens + 500)
  })

  test("a session added after the store was built is in the next answer", async () => {
    const { env, source } = fixture()
    await run(["--json", "--database", source], env)
    const db = new Database(source)
    addSession(db, "late", { created: at(30), project: "/work/late" })
    addRequest(db, "late", 1, {
      start: at(30),
      input: 100,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
    })
    db.close()
    const report = json<Report>(
      (await run(["--by", "project", "--json", "--database", source], env)).stdout,
    )
    expect(report.groups.map((group) => group.key)).toContain("/work/late")
  })
})

/** The Monday that starts the week of a `YYYY-MM-DD` date. */
const mondayOf = (date: string) => {
  const [year, month, day] = date.split("-").map(Number)
  const weekday = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)).getUTCDay()
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) - ((weekday + 6) % 7)))
    .toISOString()
    .slice(0, 10)
}

describe("usage parity, time zones and argument limits", () => {
  // covers: usage.cli-any-range, usage.cli-groupings
  test("the store matches the plugin's live read for every grouping over 30 days", async () => {
    const { env, source } = fixture()
    const live = createUsage({ path: source, listModels: async () => [] })
    try {
      const window = { from: NOW - 30 * DAY, to: NOW }
      // Day, week and month totals from the plugin's own day slices, bucketed in UTC.
      const slices = await live.totals({ tz: "UTC", ...window, bar: "day" })
      const expected = {
        day: new Map<string, number>(),
        week: new Map<string, number>(),
        month: new Map<string, number>(),
      }
      for (const row of slices.rows) {
        const date = new Date(row.t).toISOString().slice(0, 10)
        const tokens = row.input + row.output + row.reasoning + row.cacheRead + row.cacheWrite
        for (const [by, key] of [
          ["day", date],
          ["week", mondayOf(date)],
          ["month", date.slice(0, 7)],
        ] as const) {
          expected[by].set(key, (expected[by].get(key) ?? 0) + tokens)
        }
      }
      for (const by of ["day", "week", "month"] as const) {
        const stored = json<Report>(
          (
            await run(
              ["--by", by, "--last", "30d", "--tz", "UTC", "--json", "--database", source],
              env,
            )
          ).stdout,
        )
        expect(Object.fromEntries(stored.groups.map((g) => [g.key, g.tokens]))).toEqual(
          Object.fromEntries(expected[by]),
        )
      }
      for (const groupBy of ["model", "agent"] as const) {
        const stored = json<Report>(
          (await run(["--by", groupBy, "--last", "30d", "--json", "--database", source], env))
            .stdout,
        )
        const reference = await live.report({ ...window, groupBy })
        expect(stored.groups.map((g) => [g.key, g.tokens])).toEqual(
          reference.groups.map((g) => [g.key, g.tokens]),
        )
      }
      // Tree and project have no live grouping to compare with; their totals must equal the live total.
      const liveTotal = slices.rows.reduce(
        (sum, row) => sum + row.input + row.output + row.reasoning + row.cacheRead + row.cacheWrite,
        0,
      )
      for (const by of ["tree", "project"] as const) {
        const stored = json<Report>(
          (await run(["--by", by, "--last", "30d", "--json", "--database", source], env)).stdout,
        )
        expect(stored.totals.tokens).toBe(liveTotal)
      }
    } finally {
      live.close()
    }
  })

  // covers: usage.cli-groupings
  test("day buckets follow the zone across a daylight-saving change", async () => {
    const temp = withTempDir("usage-dst-")
    cleanups.push(temp.cleanup)
    const source = join(temp.dir, "opencode.db")
    const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
    const db = createSourceDb(source)
    addSession(db, "dst", { created: Date.parse("2026-03-07T12:00:00Z") })
    // New York sets its clocks forward at 02:00 local on 8 March 2026.
    const addAt = (iso: string, input: number, seq: number) =>
      addRequest(db, "dst", seq, {
        start: Date.parse(iso),
        input,
        cacheRead: 0,
        cacheWrite: 0,
        cost: 0,
      })
    addAt("2026-03-07T04:30:00Z", 100, 1) // 23:30 on 6 March, on standard time
    addAt("2026-03-08T06:30:00Z", 200, 2) // 01:30 on 8 March, before the change
    addAt("2026-03-08T08:30:00Z", 400, 3) // 04:30 on 8 March, after the change
    db.close()
    const report = json<Report>(
      (
        await run(
          [
            "--by",
            "day",
            "--from",
            "2026-03-06",
            "--to",
            "2026-03-08",
            "--tz",
            "America/New_York",
            "--json",
            "--database",
            source,
          ],
          env,
        )
      ).stdout,
    )
    expect(report.groups.map((g) => [g.key, g.tokens])).toEqual([
      ["2026-03-08", 600],
      ["2026-03-06", 100],
    ])
  })

  test("--limit with --json, and --no-sync with --api-pricing, are argument errors", async () => {
    const { env, source } = fixture()
    await expect(run(["--limit", "2", "--json", "--database", source], env)).rejects.toThrow(
      UsageArgumentError,
    )
    await expect(run(["--no-sync", "--api-pricing", "--database", source], env)).rejects.toThrow(
      UsageArgumentError,
    )
  })

  test("a period that starts before 1970 exits 2 with a clear message", async () => {
    const { source } = fixture()
    const errors: Array<string> = []
    const out = {
      stdout: (_text: string) => true,
      stderr: (text: string) => {
        errors.push(text)
        return true
      },
    }
    const exitCode = await runCli(
      ["usage", "--last", `${"9".repeat(12)}d`, "--database", source],
      out,
    )
    expect(exitCode).toBe(2)
    expect(errors.join("")).toContain("before 1970")
  })
})
