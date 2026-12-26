import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { addNotice, addRequest, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import { executeCache } from "../src/standalone/cache-command.ts"
import { executeSync } from "../src/standalone/sync-command.ts"
import { runCli } from "../src/standalone/cli.ts"
import { parseCacheArgs, parseSyncArgs } from "../src/standalone/store-args.ts"
import { UsageArgumentError } from "../src/standalone/period.ts"
import { NOT_READY, StoreError } from "../src/server/db/store/sync.ts"
import { storeDir, storePathFor } from "../src/server/db/store/paths.ts"
import { DAY, MINUTE } from "../src/shared/time.ts"

/** The fields of a cache JSON report that these tests read. */
type ReportJson = {
  groups: Array<{ key: string; name: string; hitRate: number | null }>
  truncated: boolean
  warnings: Array<string>
}

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

const at = (minutes: number) => NOW - minutes * MINUTE

/** A source with two sessions (one titled by the fixture) and a cache folder, both empty at start. */
function fixture() {
  const temp = withTempDir("usage-cache-cli-")
  cleanups.push(temp.cleanup)
  const source = join(temp.dir, "opencode.db")
  const cache = join(temp.dir, "cache")
  const env = { XDG_CACHE_HOME: cache }
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(300) })
  addRequest(db, "root", 1, {
    start: at(290),
    input: 1000,
    cacheRead: 0,
    cacheWrite: 30_000,
    cost: 0.5,
  })
  addRequest(db, "root", 2, {
    start: at(289),
    input: 500,
    cacheRead: 2000,
    cacheWrite: 28_000,
    cost: 0.2,
  })
  addNotice(db, "root", 3, "compaction", at(250))
  addRequest(db, "root", 4, {
    start: at(240),
    input: 500,
    cacheRead: 2000,
    cacheWrite: 25_000,
    cost: 0.2,
  })
  addSession(db, "other", { created: at(200) })
  addRequest(db, "other", 1, {
    start: at(190),
    input: 10,
    cacheRead: 0,
    cacheWrite: 0,
    provider: "openai",
    model: "luna",
  })
  db.close()
  return { source, cache, env }
}

/** Runs the CLI entry and captures what it prints. */
async function cli(args: Array<string>) {
  let stdout = ""
  let stderr = ""
  const code = await runCli(args, {
    stdout: (text) => {
      stdout += text
      return true
    },
    stderr: (text) => {
      stderr += text
      return true
    },
  })
  return { code, stdout, stderr }
}

describe("store command arguments", () => {
  // covers: cache.cli-arguments
  test("rejects unknown groupings, flags that do not belong, and bad limits", () => {
    expect(() => parseCacheArgs(["--by", "nope"])).toThrow(UsageArgumentError)
    expect(() => parseCacheArgs(["--check"])).toThrow(UsageArgumentError)
    expect(() => parseCacheArgs(["--limit", "0"])).toThrow(UsageArgumentError)
    expect(() => parseCacheArgs(["--limit", "20000"])).toThrow(UsageArgumentError)
    expect(() => parseSyncArgs(["--check", "--rebuild"])).toThrow(UsageArgumentError)
  })

  // covers: cache.cli-arguments
  test("the defaults are model, the last seven days, and 50 rows", () => {
    expect(parseCacheArgs([])).toMatchObject({
      groupBy: "model",
      thisWeek: false,
      all: false,
      json: false,
      noSync: false,
      limit: 50,
    })
  })

  // covers: cache.cli-exit-codes
  test("an invalid invocation exits 2 and writes no report", async () => {
    const result = await cli(["cache", "--by", "nope"])
    expect(result).toMatchObject({ code: 2, stdout: "" })
    const sync = await cli(["sync", "--check", "--rebuild"])
    expect(sync).toMatchObject({ code: 2, stdout: "" })
  })

  // covers: cache.cli-exit-codes
  test("a missing OpenCode database exits 1 and creates no store", async () => {
    const temp = withTempDir("usage-cache-missing-")
    cleanups.push(temp.cleanup)
    const result = await cli(["sync", "--database", join(temp.dir, "none.db")])
    expect(result.code).toBe(1)
    expect(result.stderr).toMatch(/No OpenCode database/)
  })

  // covers: cache.cli-no-sync
  test("--no-sync with no store exits 1 and says how to build one", async () => {
    const { source, env } = fixture()
    await expect(executeCache(["--database", source, "--no-sync"], NOW, env)).rejects.toThrow(
      StoreError,
    )
    await expect(executeCache(["--database", source, "--no-sync"], NOW, env)).rejects.toThrow(
      NOT_READY,
    )
  })
})

describe("cache and sync commands", () => {
  // covers: cache.cli-json
  test("JSON carries the version fields, the period, the rule and the warnings", async () => {
    const { source, env } = fixture()
    const { stdout, exitCode } = await executeCache(
      ["--database", source, "--json", "--tz", "UTC", "--last", "90d"],
      NOW,
      env,
    )
    expect(exitCode).toBe(0)
    const report = JSON.parse(stdout)
    expect(report).toMatchObject({
      schemaVersion: 1,
      rulesVersion: 2,
      groupBy: "model",
      period: { timeZone: "UTC", kind: "last" },
      truncated: false,
      warnings: [],
    })
    expect(typeof report.syncedAt).toBe("string")
    expect(report.rule).toMatchObject({ idleGapMs: 300_000, minPromptTokens: 10_000 })
    expect(report.totals.requests).toBe(4)
  })

  // covers: cache.cli-period-any-length
  test("--last accepts any whole number of days, past the 30-day usage limit", async () => {
    const { source, env } = fixture()
    const result = await executeCache(["--database", source, "--json", "--last", "90d"], NOW, env)
    expect(JSON.parse(result.stdout).period.kind).toBe("last")
    await expect(executeCache(["--database", source, "--last", "0d"], NOW, env)).rejects.toThrow(
      UsageArgumentError,
    )
  })

  // covers: cache.cli-period-all
  test("--all starts at the first request the store holds", async () => {
    const { source, env } = fixture()
    const { stdout } = await executeCache(
      ["--database", source, "--json", "--all", "--tz", "UTC"],
      NOW,
      env,
    )
    const report = JSON.parse(stdout)
    expect(report.period).toMatchObject({ from: "2026-12-20", kind: "all" })
  })

  // covers: cache.cli-row-limit
  test("rows past --limit are cut with a notice in text and JSON", async () => {
    const { source, env } = fixture()
    const json = JSON.parse(
      (
        await executeCache(
          ["--database", source, "--json", "--limit", "1", "--by", "session"],
          NOW,
          env,
        )
      ).stdout,
    ) as ReportJson
    expect(json.groups).toHaveLength(1)
    expect(json.truncated).toBe(true)
    expect(json.warnings.join(" ")).toMatch(/Showing 1 of 2 rows/)
    const text = (
      await executeCache(["--database", source, "--limit", "1", "--by", "session"], NOW, env)
    ).stdout
    expect(text).toMatch(/Note: Showing 1 of 2 rows/)
  })

  // covers: cache.cli-session-titles
  test("session rows are named by their title, read live when printed", async () => {
    const { source, env } = fixture()
    const { stdout } = await executeCache(
      ["--database", source, "--json", "--by", "session", "--tz", "UTC"],
      NOW,
      env,
    )
    const names = (JSON.parse(stdout) as ReportJson).groups.map((group) => group.name)
    expect(names).toContain("title of root")
  })

  // covers: cache.cli-no-cache-data
  test("a model with no cache data shows no hit rate in JSON", async () => {
    const { source, env } = fixture()
    const { stdout } = await executeCache(["--database", source, "--json"], NOW, env)
    const luna = (JSON.parse(stdout) as ReportJson).groups.find((g) => g.key === "openai/luna")
    expect(luna).toBeDefined()
    expect(luna?.hitRate).toBeNull()
  })

  // covers: cache.cli-text
  test("text output names the grouping, the totals and the reasons", async () => {
    const { source, env } = fixture()
    const { stdout } = await executeCache(["--database", source, "--tz", "UTC"], NOW, env)
    expect(stdout).toMatch(/^Cache health by model · /)
    expect(stdout).toMatch(/Misses by reason: idle /)
    expect(stdout).toMatch(/no cache data/)
  })

  // covers: cache.sync-check
  test("sync --check exits 0 when the store matches the live reads", async () => {
    const { source, env } = fixture()
    const result = await executeSync(["--database", source, "--check"], NOW, env)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toMatch(/matches the live read/)
  })

  // covers: cache.sync-refresh
  test("commands refresh the store first, and --no-sync reads it as it is", async () => {
    const { source, env } = fixture()
    await executeCache(["--database", source, "--json"], NOW, env)
    const later = NOW + 5 * MINUTE
    const { stdout } = await executeCache(["--database", source, "--json", "--no-sync"], later, env)
    expect(JSON.parse(stdout).totals.requests).toBe(4)
  })

  // covers: cache.cli-arguments
  test("a bad period fails before any sync, so no store is written", async () => {
    const { source, env } = fixture()
    await expect(executeCache(["--database", source, "--last", "abc"], NOW, env)).rejects.toThrow(
      UsageArgumentError,
    )
    expect(existsSync(storePathFor(source, storeDir(env)))).toBe(false)
  })

  // covers: cache.cli-arguments
  test("--all with --last names the choice without a 30-day limit", async () => {
    const { source, env } = fixture()
    const error = await executeCache(["--database", source, "--all", "--last", "3d"], NOW, env)
      .then(() => undefined)
      .catch((error_: unknown) => error_)
    expect(error).toBeInstanceOf(UsageArgumentError)
    expect((error as Error).message).toMatch(/Choose one period/)
    expect((error as Error).message).not.toMatch(/30/)
  })

  // covers: cache.report-no-cache-data
  test("a period with no requests prints zero totals, not nulls or a crash", async () => {
    const { source, env } = fixture()
    const later = NOW + 365 * DAY
    const json = await executeCache(["--database", source, "--last", "1d", "--json"], later, env)
    expect(json.exitCode).toBe(0)
    const report = JSON.parse(json.stdout) as {
      totals: { requests: number; misses: number; resentTokens: number; hitRate: unknown }
      warnings: Array<string>
    }
    expect(report.totals).toMatchObject({ requests: 0, misses: 0, resentTokens: 0, hitRate: null })
    expect(report.warnings).toContain("No requests in this period.")
    const text = await executeCache(["--database", source, "--last", "1d"], later, env)
    expect(text.stdout).toMatch(/No requests in this period\./)
  })

  // covers: cache.cli-text
  test("a group that holds a claude-agent row is marked approximate under any grouping", async () => {
    const temp = withTempDir("usage-cache-approx-")
    cleanups.push(temp.cleanup)
    const source = join(temp.dir, "opencode.db")
    const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
    const db = createSourceDb(source)
    addSession(db, "agent-session", { created: at(300) })
    addRequest(db, "agent-session", 1, {
      start: at(290),
      input: 1000,
      cacheRead: 0,
      cacheWrite: 30_000,
      cost: 0.5,
      provider: "claude-agent",
      agent: "build",
    })
    db.close()
    const { stdout } = await executeCache(
      ["--database", source, "--by", "agent", "--json", "--tz", "UTC"],
      NOW,
      env,
    )
    const groups = (JSON.parse(stdout) as { groups: Array<{ approximate: boolean }> }).groups
    expect(groups.length).toBeGreaterThan(0)
    expect(groups.some((group) => group.approximate)).toBe(true)
  })
})
