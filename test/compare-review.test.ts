import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addRequest, addSession, NOW } from "./cache-fixture.ts"
import { addInlineSkillLoad, addRecord, addUserText, createContextDb } from "./context-fixture.ts"
import type { Skill } from "./context-fixture.ts"
import { json, storeFixture } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { executeUsage } from "../src/standalone/usage-command.ts"
import { executeDrivers } from "../src/standalone/drivers-command.ts"
import { executeContext } from "../src/standalone/context-command.ts"
import { UsageArgumentError } from "../src/standalone/period.ts"
import { runCli } from "../src/standalone/cli.ts"
import { DAY, MINUTE } from "../src/shared/time.ts"

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

type Metric = { a: number | null; b: number | null; change: number | null; percent: number | null }
type Row = { key: string; name: string; presence: string; metrics: Record<string, Metric> }
type Section = { id: string; sortBy: string; metrics: Array<string>; rows: Array<Row> }
type Span = {
  kind: string
  from: string
  to: string
  start: string
  end: string
  days: number
  partial: boolean
}
type Compare = {
  vs: string
  a: Span
  b: Span
  equalLength: boolean
  overlap: { from: string; to: string } | null
  notes: Array<string>
  sections: Array<Section>
}
type WithCompare = { compare: Compare }

const section = (report: WithCompare, id: string): Section => {
  const found = report.compare.sections.find((item) => item.id === id)
  if (!found) {
    throw new Error(`no section ${id}`)
  }
  return found
}

const ENV = ["--from", "2026-12-14", "--to", "2026-12-20", "--tz", "UTC"]
const OLD_DAY = "2026-11-10..2026-11-10"

function usageFixture() {
  const made = storeFixture()
  cleanups.push(made.cleanup)
  return made
}

const usage = (args: Array<string>, env: Record<string, string>) =>
  executeUsage(args, NOW, env).then((out) => out.stdout)

describe("usage --vs with time groupings", () => {
  test("day, week and month are refused with exit 2, before any read", async () => {
    const { source } = usageFixture()
    for (const by of ["day", "week", "month"]) {
      let stderr = ""
      const code = await runCli(["usage", "--by", by, "--vs", "previous", "--database", source], {
        stdout: () => true,
        stderr: (text) => {
          stderr += text
          return true
        },
      })
      expect(code).toBe(2)
      expect(stderr).toContain("--vs cannot be combined with --by day, week or month")
    }
  })
})

describe("sort order matches the single-period report", () => {
  test("usage groups keep the report's order for period A", async () => {
    const { env, source } = usageFixture()
    const base = ["--by", "model", ...ENV, "--database", source]
    const single = json<{ groups: Array<{ key: string }> }>(await usage([...base, "--json"], env))
    const compared = json<WithCompare>(await usage([...base, "--vs", OLD_DAY, "--json"], env))

    expect(section(compared, "groups").sortBy).toBe("tokens")
    const aRows = section(compared, "groups")
      .rows.filter((row) => row.presence !== "b-only")
      .map((row) => row.key)
    expect(aRows).toEqual(single.groups.map((group) => group.key))
  })

  test("drivers models keep the report's order even on a tie of USD", async () => {
    const { source } = usageFixture()
    const base = ["--database", source, ...ENV]
    const single = json<{ models: Array<{ name: string }> }>(
      (await executeDrivers([...base, "--json"], NOW)).stdout,
    )
    const compared = json<WithCompare>(
      (await executeDrivers([...base, "--vs", OLD_DAY, "--json"], NOW)).stdout,
    )

    const models = section(compared, "models")
    expect(models.sortBy).toBe("usd")
    // With no price file every model costs 0, so the order is the report's own tie order.
    expect(models.rows.filter((row) => row.presence !== "b-only").map((row) => row.name)).toEqual(
      single.models.map((model) => model.name),
    )
  })

  test("drivers tools and skills are ordered by re-read tokens", async () => {
    const { source } = usageFixture()
    const compared = json<WithCompare>(
      (await executeDrivers([...ENV, "--database", source, "--vs", OLD_DAY, "--json"], NOW)).stdout,
    )
    expect(section(compared, "tools").sortBy).toBe("carriedTokens")
    expect(section(compared, "skills").sortBy).toBe("carriedTokens")
  })
})

describe("unpriced requests", () => {
  test("drivers totals count them for each period, with a note for A and for B", async () => {
    const { source } = usageFixture()
    const base = ["--database", source, ...ENV]
    const single = json<{ total: { unpriced: number } }>(
      (await executeDrivers([...base, "--json"], NOW)).stdout,
    )
    const other = json<{ total: { unpriced: number } }>(
      (
        await executeDrivers(
          ["--database", source, "--from", "2026-11-10", "--to", "2026-11-10", "--json"],
          NOW,
        )
      ).stdout,
    )
    const compared = json<WithCompare>(
      (await executeDrivers([...base, "--vs", OLD_DAY, "--json"], NOW)).stdout,
    )

    expect(section(compared, "totals").rows[0]?.metrics.unpriced).toMatchObject({
      a: single.total.unpriced,
      b: other.total.unpriced,
    })
    expect(compared.compare.notes.some((note) => note.startsWith("A: "))).toBe(true)
    expect(compared.compare.notes.some((note) => note.startsWith("B: "))).toBe(true)
  })
})

describe("partial periods", () => {
  test("a period whose last day is today is partial, and is not equal length", async () => {
    const { env, source } = usageFixture()
    // NOW is 20 Dec 12:00 UTC, so the 14–20 Dec period includes an unfinished day.
    const report = json<WithCompare>(
      await usage(
        ["--by", "model", ...ENV, "--vs", "previous", "--json", "--database", source],
        env,
      ),
    )

    expect(report.compare.a.partial).toBe(true)
    expect(report.compare.b.partial).toBe(false)
    expect(report.compare.equalLength).toBe(false)
    expect(report.compare.notes.some((note) => note.includes("A is partial"))).toBe(true)
    expect(report.compare.notes.some((note) => note.includes("equal length"))).toBe(true)
  })

  test("a period that ends before today is complete and can be equal length", async () => {
    const { env, source } = usageFixture()
    const report = json<WithCompare>(
      await usage(
        [
          "--by",
          "model",
          "--from",
          "2026-12-07",
          "--to",
          "2026-12-13",
          "--tz",
          "UTC",
          "--vs",
          "previous",
          "--json",
          "--database",
          source,
        ],
        env,
      ),
    )
    expect(report.compare.a.partial).toBe(false)
    expect(report.compare.equalLength).toBe(true)
  })

  test("the text view says a period is partial", async () => {
    const { env, source } = usageFixture()
    const out = await usage(
      ["--by", "model", ...ENV, "--vs", "previous", "--database", source],
      env,
    )
    expect(out).toContain("(7 days, partial)")
    expect(out).toContain("Note: A is partial")
  })
})

describe("exact period bounds", () => {
  test("each span carries its start and end instants and its kind", async () => {
    const { env, source } = usageFixture()
    const report = json<WithCompare>(
      await usage(
        [
          "--by",
          "model",
          "--last",
          "7d",
          "--tz",
          "UTC",
          "--vs",
          "previous",
          "--json",
          "--database",
          source,
        ],
        env,
      ),
    )

    expect(report.compare.a).toMatchObject({
      kind: "last",
      start: new Date(NOW - 7 * DAY).toISOString(),
      end: new Date(NOW).toISOString(),
    })
    expect(report.compare.b).toMatchObject({
      kind: "previous",
      start: new Date(NOW - 14 * DAY).toISOString(),
      end: new Date(NOW - 7 * DAY - 1).toISOString(),
    })
  })

  test("dated periods end at the last millisecond of their last day", async () => {
    const { env, source } = usageFixture()
    const report = json<WithCompare>(
      await usage(["--by", "model", ...ENV, "--vs", OLD_DAY, "--json", "--database", source], env),
    )
    expect(report.compare.a).toMatchObject({
      kind: "dates",
      start: "2026-12-14T00:00:00.000Z",
      end: "2026-12-20T23:59:59.999Z",
    })
    expect(report.compare.b.kind).toBe("dates")
  })
})

describe("the --vs range", () => {
  test("a reversed range is named as a --vs error", async () => {
    const { env, source } = usageFixture()
    const failure = usage(
      ["--by", "model", ...ENV, "--vs", "2026-12-10..2026-12-01", "--database", source],
      env,
    )
    await expect(failure).rejects.toThrow(UsageArgumentError)
    await expect(failure).rejects.toThrow("--vs 2026-12-10..2026-12-01 is reversed")
  })

  test("an overlapping range is reported, with the shared dates", async () => {
    const { env, source } = usageFixture()
    const report = json<WithCompare>(
      await usage(
        ["--by", "model", ...ENV, "--vs", "2026-12-18..2026-12-19", "--json", "--database", source],
        env,
      ),
    )
    expect(report.compare.overlap).toEqual({ from: "2026-12-18", to: "2026-12-19" })
    expect(report.compare.notes.some((note) => note.includes("overlap"))).toBe(true)
  })

  test("a range apart from A has no overlap", async () => {
    const { env, source } = usageFixture()
    const report = json<WithCompare>(
      await usage(["--by", "model", ...ENV, "--vs", OLD_DAY, "--json", "--database", source], env),
    )
    expect(report.compare.overlap).toBeNull()
  })
})

describe("medians and means without data", () => {
  test("drivers reports null, not zero, for a period with no requests", async () => {
    const { source } = usageFixture()
    const single = json<{
      startingContext: { median: number | null }
      estimateCoverage: number | null
    }>(
      (
        await executeDrivers(
          ["--database", source, "--from", "2026-01-01", "--to", "2026-01-02", "--json"],
          NOW,
        )
      ).stdout,
    )
    expect(single.startingContext.median).toBeNull()
    expect(single.estimateCoverage).toBeNull()

    const compared = json<WithCompare>(
      (
        await executeDrivers(
          [
            "--database",
            source,
            "--from",
            "2026-01-01",
            "--to",
            "2026-01-02",
            "--vs",
            "2026-01-03..2026-01-04",
            "--json",
          ],
          NOW,
        )
      ).stdout,
    )
    expect(section(compared, "totals").rows[0]?.metrics).toMatchObject({
      meanPrompt: { a: null, b: null, change: null },
      startMedian: { a: null, b: null, change: null },
    })
  })
})

/** A one-session context database. The window under test lies in the autumn of 2026. */
function contextDbForDst() {
  const temp = withTempDir("usage-compare-dst-")
  cleanups.push(temp.cleanup)
  const source = join(temp.dir, "opencode.db")
  const db = createContextDb(source)
  const skill: Skill = { id: "alpha", name: "alpha", description: "Synthetic skill" }
  addSession(db, "recent", { created: NOW - 600 * MINUTE })
  addUserText(db, "recent", 1, NOW - 600 * MINUTE, "Summarise")
  addRequest(db, "recent", 2, {
    start: NOW - 590 * MINUTE,
    input: 1000,
    cacheRead: 0,
    cacheWrite: 0,
  })
  addInlineSkillLoad(db, "recent", 3, NOW - 580 * MINUTE, "alpha")
  addRecord(db, "recent", { skills: [skill] })
  db.close()
  return source
}

describe("context --vs across daylight saving", () => {
  test("a 90-day period across the autumn change still fits the limit", async () => {
    const source = contextDbForDst()
    const report = json<WithCompare & { period: { from: string; to: string } }>(
      (
        await executeContext(
          [
            "--database",
            source,
            "--from",
            "2026-08-03",
            "--to",
            "2026-10-31",
            "--tz",
            "Europe/Berlin",
            "--vs",
            "previous",
            "--json",
          ],
          NOW,
        )
      ).stdout,
    )
    expect(report.period).toMatchObject({ from: "2026-08-03", to: "2026-10-31" })
    expect(report.compare.b).toMatchObject({
      from: "2026-05-05",
      to: "2026-08-02",
      days: 90,
    })
    expect(report.compare.equalLength).toBe(true)
  })

  test("a 91-day period still exceeds the limit", async () => {
    const source = contextDbForDst()
    await expect(
      executeContext(
        [
          "--database",
          source,
          "--from",
          "2026-08-02",
          "--to",
          "2026-10-31",
          "--tz",
          "Europe/Berlin",
          "--json",
        ],
        NOW,
      ),
    ).rejects.toThrow("90-day usage limit")
  })
})

describe("context skills order", () => {
  test("a long skill leads a short one with the same advertising count, and --limit keeps it", async () => {
    const temp = withTempDir("usage-compare-skills-")
    cleanups.push(temp.cleanup)
    const source = join(temp.dir, "opencode.db")
    const db = createContextDb(source)
    const short: Skill = { id: "aaa-short", name: "short", description: "x" }
    const long: Skill = { id: "zzz-long", name: "long", description: "y".repeat(2000) }
    addSession(db, "recent", { created: NOW - 600 * MINUTE })
    addUserText(db, "recent", 1, NOW - 600 * MINUTE, "Summarise")
    addRequest(db, "recent", 2, {
      start: NOW - 590 * MINUTE,
      input: 1000,
      cacheRead: 0,
      cacheWrite: 0,
    })
    addRecord(db, "recent", { skills: [short, long] })
    db.close()
    const args = [
      "--database",
      source,
      "--from",
      "2026-12-14",
      "--to",
      "2026-12-20",
      "--tz",
      "UTC",
      "--vs",
      OLD_DAY,
    ]

    const report = json<WithCompare>((await executeContext([...args, "--json"], NOW)).stdout)
    expect(section(report, "skills").sortBy).toBe("summedListTokens")
    const ids = section(report, "skills")
      .rows.filter((row) => row.presence !== "b-only")
      .map((row) => row.key)
    expect(ids).toEqual(["zzz-long", "aaa-short"])

    const text = (await executeContext([...args, "--limit", "1"], NOW)).stdout
    expect(text).toContain("zzz-long")
    expect(text).not.toContain("aaa-short")
  })
})
