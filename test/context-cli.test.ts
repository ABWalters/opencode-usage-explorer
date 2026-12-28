import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addNotice, addRequest, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import {
  addInlineSkillLoad,
  addPartSkillLoad,
  addRecord,
  addUserInvocation,
  addUserText,
  createContextDb,
  setDirectory,
} from "./context-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import { runCli } from "../src/standalone/cli.ts"
import { parseContextArgs } from "../src/standalone/store-args.ts"
import { UsageArgumentError } from "../src/standalone/period.ts"
import { MINUTE } from "../src/shared/time.ts"

type ContextJson = {
  schemaVersion: number
  method: { tokensPerChar: number }
  excluded: { temporaryDirectory: number; unmeasured: number; forked: number }
  groups: Array<{
    scope: string
    agent: string | null
    coverage: {
      sessions: number
      estimated: number
      compacted: number
      noRecord: number
      withoutSkillList: number
      scaled: number
    }
    measured: number | null
  }>
  skills: {
    total: number
    shown: number
    rows: Array<{
      id: string
      advertised: number
      completedCalls: number
      userInvocations: number
      summedListTokens: number
    }>
  }
  neverUsed: { count: number; summedListTokens: number; perSession: number | null }
  sessionListTokens: number
}

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

const at = (minutes: number) => NOW - minutes * MINUTE

// The fixture lies in the seven days to NOW. A fixed window keeps the tests independent of today.
const WINDOW = ["--from", "2026-12-14", "--to", "2026-12-20", "--tz", "UTC"]

/**
 * A synthetic database for the seven-day window. Sessions in the session set:
 * - main-1: both skills advertised; a completed inline skill call of alpha; user invokes delta in main-3.
 * - sub-1: subagent with alpha only; a completed part skill call of alpha.
 * - main-2: compacted, so it keeps its start but has no estimates.
 * - main-3: no instruction record; completed inline skill call of gamma, plus a failed gamma call.
 * Left out, with skill uses that follow the rules: old (starts before the window, but makes an alpha call inside
 * it, which counts); eval-1 (temp directory); empty-1 (no prompt tokens); fork-1 (a fork whose
 * copied history contains an alpha call, which does not count).
 */
function fixture() {
  const temp = withTempDir("usage-context-cli-")
  cleanups.push(temp.cleanup)
  const source = join(temp.dir, "opencode.db")
  const db = createContextDb(source)

  addSession(db, "main-1", { created: at(600) })
  addUserText(db, "main-1", 1, at(600), "Summarise the repo")
  addRequest(db, "main-1", 2, { start: at(590), input: 1000, cacheRead: 2000, cacheWrite: 30_000 })
  addInlineSkillLoad(db, "main-1", 3, at(580), "alpha")
  addRecord(db, "main-1", {
    skills: [synthetic("alpha"), synthetic("beta"), synthetic("delta")],
    text: { "core/instructions": [{ path: "AGENTS.md", content: "hello world" }] },
  })

  addSession(db, "sub-1", { parent: "main-1", created: at(500) })
  addUserText(db, "sub-1", 1, at(500), "Find the files")
  addRequest(db, "sub-1", 2, { start: at(495), input: 500, cacheRead: 0, cacheWrite: 4000 })
  addPartSkillLoad(db, "sub-1", 3, at(490), "alpha")
  addRecord(db, "sub-1", { skills: [synthetic("alpha")] })

  addSession(db, "main-2", { created: at(400) })
  addUserText(db, "main-2", 1, at(400), "Continue")
  addRequest(db, "main-2", 2, { start: at(390), input: 0, cacheRead: 0, cacheWrite: 20_000 })
  addNotice(db, "main-2", 3, "compaction", at(350))
  addRecord(db, "main-2", { skills: [synthetic("beta")], epoch: 4 })

  addSession(db, "main-3", { created: at(300) })
  addUserText(db, "main-3", 1, at(300), "Check the build")
  addRequest(db, "main-3", 2, { start: at(290), input: 1000, cacheRead: 9000, cacheWrite: 0 })
  addInlineSkillLoad(db, "main-3", 3, at(280), "gamma")
  addInlineSkillLoad(db, "main-3", 4, at(270), "gamma", "error")
  addUserInvocation(db, "main-3", 5, at(265), "delta")

  // Starts before the window, but its load falls inside it: the load counts.
  addSession(db, "old", { created: at(20_000) })
  addRequest(db, "old", 1, { start: at(20_000), input: 100, cacheRead: 0, cacheWrite: 0 })
  addRecord(db, "old", { skills: [synthetic("alpha")] })
  addInlineSkillLoad(db, "old", 2, at(100), "alpha")

  // An eval run in a system temp directory: no skill key, and a skill call that must not count.
  addSession(db, "eval-1", { created: at(250) })
  addUserText(db, "eval-1", 1, at(250), "Route this task")
  addRequest(db, "eval-1", 2, { start: at(240), input: 500, cacheRead: 4500, cacheWrite: 0 })
  addInlineSkillLoad(db, "eval-1", 3, at(230), "gamma")
  addRecord(db, "eval-1", { text: { "core/date": "Mon Dec 14 2026" } })
  setDirectory(db, "eval-1", "/tmp/synthetic-eval")

  // A request with no prompt tokens: no measured start to report.
  addSession(db, "empty-1", { created: at(200) })
  addRequest(db, "empty-1", 1, { start: at(190), input: 0, cacheRead: 0, cacheWrite: 0 })

  // A fork: its first request is in the window, and its copied history (before it was created)
  // holds an alpha load that must not count again.
  addSession(db, "fork-1", { fork: "main-1", created: at(150) })
  addInlineSkillLoad(db, "fork-1", 1, at(400), "alpha")
  addRequest(db, "fork-1", 2, { start: at(140), input: 800, cacheRead: 0, cacheWrite: 0 })

  db.close()
  return { source }
}

/** An invented skill, the same shape as the instruction record's list. */
function synthetic(id: string) {
  return { id, name: id, description: `Synthetic description for ${id}.` }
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

const rowsOf = (json: ContextJson) => Object.fromEntries(json.skills.rows.map((r) => [r.id, r]))

describe("starting-context command", () => {
  // covers: context.measured-start
  test("reports coverage and measured starts for the session set only", async () => {
    const { source } = fixture()
    const result = await cli(["context", ...WINDOW, "--json", "--database", source])
    expect(result.code).toBe(0)
    const json = JSON.parse(result.stdout) as ContextJson
    expect(json.schemaVersion).toBe(1)
    expect(json.method.tokensPerChar).toBe(0.41)
    expect(json.excluded).toEqual({ temporaryDirectory: 1, unmeasured: 1, forked: 1 })

    const all = json.groups.find((g) => g.scope === "all")
    expect(all?.coverage).toEqual({
      sessions: 4,
      estimated: 3,
      compacted: 1,
      noRecord: 1,
      withoutSkillList: 1,
      scaled: 0,
    })
    // Measured starts of 33,000, 4,500, 20,000 and 10,000: the median is the mean of the middle two.
    expect(all?.measured).toBe(15_000)
  })

  // covers: context.skills
  test("loads come from every counted session, completed calls only, with invocations apart", async () => {
    const { source } = fixture()
    const json = JSON.parse(
      (await cli(["context", ...WINDOW, "--json", "--database", source])).stdout,
    ) as ContextJson
    const rows = rowsOf(json)
    // alpha: main-1 inline, sub-1 part, and old's load inside the window. The fork's copy is not.
    expect(rows.alpha).toMatchObject({ advertised: 2, completedCalls: 3, userInvocations: 0 })
    // gamma: main-3's completed call. Its failed call, and the temp run's load, do not count.
    expect(rows.gamma).toMatchObject({ advertised: 0, completedCalls: 1 })
    // delta is advertised and never called, but the user invoked it: not never used.
    expect(rows.delta).toMatchObject({ advertised: 1, completedCalls: 0, userInvocations: 1 })
    // beta is advertised by main-1 and never loaded or invoked.
    expect(rows.beta).toMatchObject({ advertised: 1, completedCalls: 0, userInvocations: 0 })
    expect(json.neverUsed.count).toBe(1)
    expect(json.skills.rows[0]?.id).toBe("alpha")
  })

  // covers: context.skills
  test("the never-used total is summed once per session; the per-session figure is a median", async () => {
    const { source } = fixture()
    const json = JSON.parse(
      (await cli(["context", ...WINDOW, "--json", "--database", source])).stdout,
    ) as ContextJson
    const beta = rowsOf(json).beta
    expect(beta?.summedListTokens).toBeGreaterThan(0)
    expect(json.neverUsed.summedListTokens).toBe(beta?.summedListTokens ?? -1)
    // Three estimated sessions: only main-1 carries beta, so the median over them is 0.
    expect(json.neverUsed.perSession).toBe(0)
    expect(json.sessionListTokens).toBeGreaterThan(json.neverUsed.summedListTokens)
  })

  // covers: context.temp-directories
  test("sessions in system temp directories are left out and counted, unless included", async () => {
    const { source } = fixture()
    const excluded = JSON.parse(
      (await cli(["context", ...WINDOW, "--json", "--database", source])).stdout,
    ) as ContextJson
    expect(excluded.excluded.temporaryDirectory).toBe(1)
    expect(excluded.groups[0]?.coverage.sessions).toBe(4)

    const included = await cli([
      "context",
      ...WINDOW,
      "--json",
      "--include-temp",
      "--database",
      source,
    ])
    const json = JSON.parse(included.stdout) as ContextJson
    expect(json.excluded.temporaryDirectory).toBe(0)
    expect(json.groups[0]?.coverage.sessions).toBe(5)
    expect(rowsOf(json).gamma?.completedCalls).toBe(2)

    const text = await cli(["context", ...WINDOW, "--database", source])
    expect(text.stdout).toContain("1 sessions in system temp directories were left out")
  })

  // covers: context.session-set
  test("forks are left out of the session set and counted, and their copied loads do not count", async () => {
    const { source } = fixture()
    const json = JSON.parse(
      (await cli(["context", ...WINDOW, "--json", "--database", source])).stdout,
    ) as ContextJson
    expect(json.excluded.forked).toBe(1)
    expect(json.groups[0]?.coverage.sessions).toBe(4)
    expect(rowsOf(json).alpha?.completedCalls).toBe(3)
    const text = await cli(["context", ...WINDOW, "--database", source])
    expect(text.stdout).toContain("1 forked sessions are left out")
  })

  // covers: context.skills
  test("the text report names the scope, the never-loaded skills and the notes", async () => {
    const { source } = fixture()
    const result = await cli(["context", ...WINDOW, "--database", source])
    expect(result.code).toBe(0)
    expect(result.stdout).toContain("Starting context")
    expect(result.stdout).toContain("Start (measured)")
    expect(result.stdout).toContain("List tokens summed over sessions")
    expect(result.stdout).toContain("User invocations")
    expect(result.stdout).toContain(
      "Never used (no completed call, no user invocation): 1 advertised skills",
    )
    expect(result.stdout).toContain("1 compacted sessions are left out")
    expect(result.stdout).toContain("1 sessions have no instruction record")
  })

  // covers: context.cli-command
  test("--limit caps the skill rows and says how many were left out", async () => {
    const { source } = fixture()
    const result = await cli(["context", ...WINDOW, "--json", "--limit", "1", "--database", source])
    const json = JSON.parse(result.stdout) as ContextJson
    expect(json.skills).toMatchObject({ shown: 1 })
    expect(json.skills.rows.map((r) => r.id)).toEqual(["alpha"])
  })

  // covers: context.schema
  test("a database without the instruction records fails with the schema message", async () => {
    const temp = withTempDir("usage-context-cli-")
    cleanups.push(temp.cleanup)
    const source = join(temp.dir, "opencode.db")
    createSourceDb(source).close()
    const result = await cli(["context", ...WINDOW, "--database", source])
    expect(result.code).toBe(1)
    expect(result.stdout).toBe("")
    expect(result.stderr).toContain("not supported")
    expect(result.stderr).toContain("instruction_state")
  })

  // covers: context.ratio
  test("the ratio is reported and must be a number from 0.05 to 1", async () => {
    const { source } = fixture()
    const half = await cli(["context", ...WINDOW, "--json", "--ratio", "0.5", "--database", source])
    expect((JSON.parse(half.stdout) as ContextJson).method.tokensPerChar).toBe(0.5)
    const zero = await cli(["context", "--ratio", "0", "--database", source])
    expect(zero).toMatchObject({ code: 2, stdout: "" })
  })

  // covers: context.cli-command
  test("an invalid period or limit exits 2 and reports nothing", async () => {
    const { source } = fixture()
    const tooLong = await cli(["context", "--last", "91d", "--database", source])
    expect(tooLong).toMatchObject({ code: 2, stdout: "" })
    const longest = await cli(["context", "--last", "90d", "--json", "--database", source])
    expect(longest.code).toBe(0)
    const badLimit = await cli(["context", "--limit", "0", "--database", source])
    expect(badLimit).toMatchObject({ code: 2, stdout: "" })
  })

  // covers: context.cli-command
  test("the arguments reject a repeated flag and default the skill limit to 25", () => {
    expect(parseContextArgs([])).toMatchObject({ thisWeek: false, json: false, limit: 25 })
    expect(() => parseContextArgs(["--json", "--json"])).toThrow(UsageArgumentError)
  })
})
