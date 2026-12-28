import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addRequest, addSession, NOW } from "./cache-fixture.ts"
import { addInlineSkillLoad, addRecord, addUserText, createContextDb } from "./context-fixture.ts"
import type { Skill } from "./context-fixture.ts"
import { EXPECTED, json, storeFixture } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { executeUsage } from "../src/standalone/usage-command.ts"
import { executeDrivers } from "../src/standalone/drivers-command.ts"
import { executeContext } from "../src/standalone/context-command.ts"
import { parseVs, resolveComparison } from "../src/standalone/compare-period.ts"
import { resolvePeriod, UsageArgumentError } from "../src/standalone/period.ts"
import { runCli } from "../src/standalone/cli.ts"
import { DAY, MINUTE } from "../src/shared/time.ts"
import { diffSection } from "../src/model/compare.ts"

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

/** The `compare` block as the JSON views write it, with the fields these tests read. */
type Metric = { a: number | null; b: number | null; change: number | null; percent: number | null }
type Row = { key: string; name: string; presence: string; metrics: Record<string, Metric> }
type Section = { id: string; metrics: Array<string>; rows: Array<Row> }
type Compare = {
  schemaVersion: number
  vs: string
  a: { from: string; to: string; days: number }
  b: { from: string; to: string; days: number }
  equalLength: boolean
  sections: Array<Section>
}
type WithCompare = { compare: Compare }

const sectionOf = (report: WithCompare, id: string) => {
  const found = report.compare.sections.find((section) => section.id === id)
  if (!found) {
    throw new Error(`no section ${id}`)
  }
  return found
}

const ENV_ARGS = ["--from", "2026-12-14", "--to", "2026-12-20", "--tz", "UTC"]
/** Period B in these tests: 10 Nov 2026, which holds only the 40-day-old request. */
const OLD_DAY = "2026-11-10..2026-11-10"

// covers: compare.periods
describe("comparison periods", () => {
  test("parses previous and dated ranges, and refuses anything else", () => {
    expect(parseVs("previous")).toEqual({ kind: "previous" })
    expect(parseVs("2026-12-06..2026-12-12")).toEqual({
      kind: "range",
      from: "2026-12-06",
      to: "2026-12-12",
    })
    expect(parseVs(undefined)).toBeUndefined()
    expect(() => parseVs("last-week")).toThrow(UsageArgumentError)
    expect(() => parseVs("2026-12-06")).toThrow(UsageArgumentError)
  })

  test("previous is the same number of local days just before a dated period", () => {
    const a = resolvePeriod({ from: "2026-12-13", to: "2026-12-19", tz: "UTC" }, NOW, 30)
    const { b } = resolveComparison(a, { kind: "previous" }, 30, NOW)
    expect([b.fromDate, b.toDate]).toEqual(["2026-12-06", "2026-12-12"])
  })

  test("previous of a rolling period ends where it starts", () => {
    const a = resolvePeriod({ last: "7d", tz: "UTC" }, NOW, 30)
    const { b } = resolveComparison(a, { kind: "previous" }, 30, NOW)
    expect(b.to).toBe(a.from - 1)
    expect(b.from).toBe(a.from - 7 * DAY)
  })

  test("previous has no start for --all, so it is refused", () => {
    const a = resolvePeriod({ all: true, tz: "UTC" }, NOW, Number.POSITIVE_INFINITY)
    expect(() => resolveComparison(a, { kind: "previous" }, 30, NOW)).toThrow(UsageArgumentError)
  })
})

function usageFixture() {
  const made = storeFixture()
  cleanups.push(made.cleanup)
  return made
}

describe("usage --vs", () => {
  // covers: compare.rows, compare.lengths, compare.json
  test("compares rows across periods; a row in one period only has a presence", async () => {
    const { env, source } = usageFixture()
    const out = await executeUsage(
      ["--by", "model", ...ENV_ARGS, "--vs", OLD_DAY, "--json", "--database", source],
      NOW,
      env,
    )
    const report = json<{ totals: { tokens: number } } & WithCompare>(out.stdout)

    // Period A is the single-period report, unchanged.
    expect(report.totals.tokens).toBe(EXPECTED.modelTokens)
    expect(report.compare.equalLength).toBe(false)
    expect(report.compare.a).toMatchObject({ from: "2026-12-14", to: "2026-12-20", days: 7 })
    expect(report.compare.b).toMatchObject({ from: "2026-11-10", to: "2026-11-10", days: 1 })

    const totals = sectionOf(report, "totals").rows[0]?.metrics.tokens
    expect(totals).toMatchObject({ a: EXPECTED.modelTokens, b: 700, change: 13_180 })
    const gpt = sectionOf(report, "groups").rows.find((row) => row.name.includes("gpt"))
    expect(gpt?.presence).toBe("a-only")
    expect(gpt?.metrics.tokens).toMatchObject({ a: 9420, b: 0, change: 9420, percent: null })
  })

  test("with no --vs, the report has no compare block and the same fields", async () => {
    const { env, source } = usageFixture()
    const single = json<Record<string, unknown>>(
      (await executeUsage(["--by", "model", ...ENV_ARGS, "--json", "--database", source], NOW, env))
        .stdout,
    )
    const compared = json<Record<string, unknown>>(
      (
        await executeUsage(
          ["--by", "model", ...ENV_ARGS, "--vs", OLD_DAY, "--json", "--database", source],
          NOW,
          env,
        )
      ).stdout,
    )

    expect(single).not.toHaveProperty("compare")
    for (const key of Object.keys(single)) {
      if (key !== "syncedAt") {
        expect(compared[key]).toEqual(single[key])
      }
    }
  })

  test("previous compares with the days just before a rolling week", async () => {
    const { env, source } = usageFixture()
    const out = await executeUsage(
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
      NOW,
      env,
    )
    const report = json<WithCompare>(out.stdout)

    expect(report.compare.vs).toBe("previous")
    expect(report.compare.equalLength).toBe(true)
    expect(report.compare.b).toMatchObject({ from: "2026-12-06", to: "2026-12-13", days: 7 })
    // The old request is 40 days back, so the week before this one holds no usage.
    expect(sectionOf(report, "totals").rows[0]?.metrics.tokens).toMatchObject({
      b: 0,
      percent: null,
    })
  })

  test("text view puts A and B side by side and states unequal lengths", async () => {
    const { env, source } = usageFixture()
    const out = await executeUsage(
      ["--by", "model", ...ENV_ARGS, "--vs", OLD_DAY, "--database", source],
      NOW,
      env,
    )
    expect(out.stdout).toContain("Usage compare by model")
    // NOW is 20 Dec, so A's last day is not over and A is partial.
    expect(out.stdout).toContain("Compare · A 2026-12-14 – 2026-12-20 (7 days, partial)")
    expect(out.stdout).toContain("(A only)")
    expect(out.stdout).toContain("The periods differ in length (7 and 1 days)")
  })

  test("refuses bad comparisons before anything is read or written", async () => {
    const { env, source } = usageFixture()
    const base = ["--by", "model", "--database", source]
    await expect(executeUsage([...base, "--vs", "soon"], NOW, env)).rejects.toThrow(
      UsageArgumentError,
    )
    await expect(executeUsage([...base, "--all", "--vs", "previous"], NOW, env)).rejects.toThrow(
      UsageArgumentError,
    )
  })

  // covers: compare.command
  test("sessions does not take --vs", async () => {
    let stderr = ""
    const code = await runCli(["sessions", "--vs", "previous"], {
      stdout: () => true,
      stderr: (text) => {
        stderr += text
        return true
      },
    })
    expect(code).toBe(2)
    expect(stderr).toContain('Unknown option "--vs"')
  })
})

describe("drivers --vs", () => {
  test("each side matches the single-period report for that period", async () => {
    const { source } = usageFixture()
    const base = ["--database", source, ...ENV_ARGS, "--json"]
    const single = json<{ total: { requests: number; usd: number } }>(
      (await executeDrivers(base, NOW)).stdout,
    )
    const other = json<{ total: { requests: number; usd: number } }>(
      (
        await executeDrivers(
          ["--database", source, "--from", "2026-11-10", "--to", "2026-11-10", "--json"],
          NOW,
        )
      ).stdout,
    )
    const compared = json<{ total: { requests: number; usd: number } } & WithCompare>(
      (await executeDrivers([...base, "--vs", OLD_DAY], NOW)).stdout,
    )

    expect(compared.total).toEqual(single.total)
    const requests = sectionOf(compared, "totals").rows[0]?.metrics.requests
    expect(requests).toMatchObject({ a: single.total.requests, b: other.total.requests })
    // Without --prices every USD figure is unknown: null in the JSON, a dash in the text.
    const usd = sectionOf(compared, "totals").rows[0]?.metrics.usd
    expect(usd?.a).toBeNull()
    expect(usd?.b).toBeNull()
  })

  test("without --prices the text compare shows a dash for USD, not $0.00", async () => {
    const { source } = usageFixture()
    const out = await executeDrivers(["--database", source, ...ENV_ARGS, "--vs", OLD_DAY], NOW)
    expect(out.stdout).not.toContain("$0.00")
  })

  // covers: compare.split
  test("keeps --split beside --vs", async () => {
    const { source } = usageFixture()
    const out = await executeDrivers(
      [
        "--database",
        source,
        ...ENV_ARGS,
        "--vs",
        OLD_DAY,
        "--split",
        "2026-12-15T12:00:00Z",
        "--json",
      ],
      NOW,
    )
    const report = json<{ split: { at: string } | null } & WithCompare>(out.stdout)
    expect(report.split?.at).toBe("2026-12-15T12:00:00.000Z")
    expect(report.compare.sections.map((section) => section.id)).toContain("totals")
  })

  test("text view keeps the scope line and states what is measured", async () => {
    const { source } = usageFixture()
    const out = await executeDrivers(
      ["--database", source, ...ENV_ARGS, "--vs", OLD_DAY, "--roots"],
      NOW,
    )
    expect(out.stdout).toContain("Drivers · all agents, root sessions")
    expect(out.stdout).toContain("Tokens are measured.")
  })
})

function contextFixture() {
  const temp = withTempDir("usage-compare-context-")
  cleanups.push(temp.cleanup)
  const source = join(temp.dir, "opencode.db")
  const db = createContextDb(source)
  const alpha: Skill = { id: "alpha", name: "alpha", description: "Synthetic skill" }
  const beta: Skill = { id: "beta", name: "beta", description: "Synthetic skill" }
  const old = NOW - 40 * DAY

  addSession(db, "recent", { created: NOW - 600 * MINUTE })
  addUserText(db, "recent", 1, NOW - 600 * MINUTE, "Summarise")
  addRequest(db, "recent", 2, {
    start: NOW - 590 * MINUTE,
    input: 1000,
    cacheRead: 2000,
    cacheWrite: 30_000,
  })
  addInlineSkillLoad(db, "recent", 3, NOW - 580 * MINUTE, "alpha")
  addRecord(db, "recent", { skills: [alpha, beta] })

  addSession(db, "earlier", { created: old })
  addUserText(db, "earlier", 1, old, "Old work")
  addRequest(db, "earlier", 2, {
    start: old + MINUTE,
    input: 1000,
    cacheRead: 0,
    cacheWrite: 10_000,
  })
  addRecord(db, "earlier", { skills: [alpha] })
  db.close()
  return { source }
}

describe("context --vs", () => {
  test("skills in one period only are marked, and each side matches its own report", async () => {
    const { source } = contextFixture()
    const base = ["--database", source, ...ENV_ARGS]
    const other = json<{ groups: Array<{ coverage: { sessions: number } }> }>(
      (
        await executeContext(
          ["--database", source, "--from", "2026-11-10", "--to", "2026-11-10", "--json"],
          NOW,
        )
      ).stdout,
    )
    const compared = json<WithCompare>(
      (await executeContext([...base, "--vs", OLD_DAY, "--json"], NOW)).stdout,
    )

    expect(sectionOf(compared, "totals").rows[0]?.metrics.sessions).toMatchObject({
      a: 1,
      b: other.groups[0]?.coverage.sessions,
    })
    const beta = sectionOf(compared, "skills").rows.find((row) => row.key === "beta")
    expect(beta).toMatchObject({ presence: "a-only" })
    expect(beta?.metrics.advertised).toMatchObject({ a: 1, b: 0 })
    const alpha = sectionOf(compared, "skills").rows.find((row) => row.key === "alpha")
    expect(alpha?.presence).toBe("both")
  })

  test("text view labels notes by period", async () => {
    const { source } = contextFixture()
    const out = await executeContext([...ENV_ARGS, "--database", source, "--vs", OLD_DAY], NOW)
    expect(out.stdout).toContain("Starting context")
    expect(out.stdout).toContain("Compare · A 2026-12-14 – 2026-12-20 (7 days, partial)")
    expect(out.stdout).toContain("beta (A only)")
  })
})

describe("the comparison rule", () => {
  test("sorts rows by the first metric, and gives a one-sided row the empty values", () => {
    const section = diffSection({
      id: "x",
      sortBy: "n",
      metrics: ["n", "usd"],
      a: [
        { key: "p", name: "P", values: { n: 10, usd: 1 } },
        { key: "only-a", name: "Only A", values: { n: 3, usd: 2 } },
      ],
      b: [
        { key: "p", name: "P", values: { n: 5, usd: 1 } },
        { key: "only-b", name: "Only B", values: { n: 4, usd: 0 } },
      ],
      empty: { n: 0, usd: 0 },
    })

    // Rows in A come first, by A's value; the row only in B comes last.
    expect(section.rows.map((row) => row.key)).toEqual(["p", "only-a", "only-b"])
    expect(section.rows[0]?.metrics.n).toEqual({ a: 10, b: 5, change: 5, percent: 100 })
    expect(section.rows[1]?.metrics.n).toEqual({ a: 3, b: 0, change: 3, percent: null })
    expect(section.rows[2]?.presence).toBe("b-only")
    expect(section.rows[2]?.metrics.n).toEqual({ a: 0, b: 4, change: -4, percent: -100 })
  })
})

describe("usage --vs: requests", () => {
  // covers: compare.rows
  test("requests are compared alongside tokens in the totals and the groups", async () => {
    const { env, source } = usageFixture()
    const out = await executeUsage(
      ["--by", "model", ...ENV_ARGS, "--vs", OLD_DAY, "--json", "--database", source],
      NOW,
      env,
    )
    const report = json<WithCompare>(out.stdout)
    const totals = sectionOf(report, "totals").rows[0]?.metrics.requests
    expect(totals?.a).toBeGreaterThan(0)
    expect(typeof totals?.b).toBe("number")
    const text = await executeUsage(
      ["--by", "model", ...ENV_ARGS, "--vs", OLD_DAY, "--database", source],
      NOW,
      env,
    )
    expect(text.stdout).toContain("Requests")
  })
})
