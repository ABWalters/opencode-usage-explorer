import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addNotice, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { MINUTE, SECOND } from "../src/shared/time.ts"
import { assistant, shell, subagentCall, toolCall } from "./session-tree-kit.ts"
import { executeSession } from "../src/standalone/session-command.ts"
import { executeSessions } from "../src/standalone/sessions-command.ts"
import { executeDrivers } from "../src/standalone/drivers-command.ts"
import { executeUsage } from "../src/standalone/usage-command.ts"

/**
 * Three session trees with invented times. `root` has priced requests, a shell call, two calls that
 * delegate to `child` (the second resumes it), and a question. `scratch` runs in a temp directory
 * and `other` has no recorded cost: both are unpriced, so a cost sort cannot rank them.
 */
function fixture() {
  const temp = withTempDir("session-reports-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(120), project: "/work/gamma" })
  addSession(db, "child", { parent: "root", created: at(89), project: "/work/gamma" })
  addSession(db, "scratch", { created: at(96), project: "/tmp/x" })
  db.run("UPDATE session_v2 SET directory = '/tmp/x' WHERE id = 'scratch'")
  addSession(db, "other", { created: at(80), project: "/work/delta" })
  addNotice(db, "root", 1, "user", at(120))
  assistant(db, "root", 2, {
    start: at(118),
    completed: at(100),
    input: 1000,
    output: 100,
    cacheRead: 2000,
    cost: 0.4,
    content: [shell(at(117), 60 * SECOND)],
  })
  assistant(db, "root", 3, {
    start: at(90),
    completed: at(89),
    input: 3000,
    output: 50,
    cost: 0.6,
    content: [subagentCall(at(90), 10 * SECOND), subagentCall(at(90) + SECOND, 10 * SECOND)],
  })
  assistant(db, "root", 4, {
    start: at(56),
    completed: at(55),
    input: 100,
    output: 10,
    cost: 0.01,
    content: [toolCall("question", {}, at(56), MINUTE)],
  })
  addNotice(db, "root", 5, "user", at(30))
  assistant(db, "child", 1, {
    start: at(88),
    completed: at(87),
    input: 500,
    output: 20,
    cost: 0.1,
    agent: "explore",
    provider: "openai",
    model: "gpt",
  })
  assistant(db, "scratch", 1, { start: at(95), completed: at(94), input: 200, output: 10, cost: 0 })
  assistant(db, "other", 1, { start: at(79), completed: at(78), input: 200, output: 10, cost: 0 })
  db.close()
  return { source, env, cleanup: temp.cleanup }
}

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

function made() {
  const f = fixture()
  cleanups.push(f.cleanup)
  return f
}

describe("sessions: start, end, busy and tool time, sortable", () => {
  // covers: sessions.tree-time
  test("each tree has its start, end, busy and tool run time; a start sort is newest first", async () => {
    const { source, env } = made()
    const report = json<{
      sessions: Array<{ id: string; startedAt: string; busyMs: number; toolMs: number }>
    }>(
      (
        await executeSessions(
          ["--sort", "start", "--json", "--include-temp", "--database", source],
          NOW,
          env,
        )
      ).stdout,
    )
    expect(report.sessions.map((tree) => tree.id)).toEqual(["other", "scratch", "root"])
    const root = report.sessions.find((tree) => tree.id === "root")
    // The shell call ran 60s; delegations and the question are not tool time.
    expect(root?.toolMs).toBe(60 * SECOND)
    expect(root?.busyMs).toBeGreaterThan(0)
    expect(root?.startedAt).toBe(new Date(at(118)).toISOString())
  })

  // covers: sessions.cost-sort-warning
  test("a cost sort warns when most trees have no recorded cost; other sorts do not", async () => {
    const { source, env } = made()
    const byCost = json<{ notes: Array<string> }>(
      (
        await executeSessions(
          ["--sort", "cost", "--json", "--include-temp", "--database", source],
          NOW,
          env,
        )
      ).stdout,
    )
    expect(byCost.notes).toEqual([expect.stringContaining("does not rank 2 of 3 trees")])
    const byTokens = json<{ notes: Array<string> }>(
      (await executeSessions(["--sort", "tokens", "--json", "--database", source], NOW, env))
        .stdout,
    )
    expect(byTokens.notes).toEqual([])
  })

  // covers: sessions.unknown-cost
  test("text shows a dash, not $0.00, for a tree whose cost is unknown", async () => {
    const { source, env } = made()
    const text = (await executeSessions(["--sort", "cost", "--database", source], NOW, env)).stdout
    expect(text).toContain("\t–\t")
    expect(text).not.toMatch(/scratch\t[^\n]*\$0\.00/)
  })
})

describe("session: wall split, agent-by-model rollup and delegations", () => {
  // covers: session.wall-split
  test("the wall split adds up: busy, waiting on the user and idle make up the wall time", async () => {
    const { source, env } = made()
    const report = json<{
      wall: {
        wallMs: number
        busyMs: number
        toolBusyMs: number
        waitingUserMs: number
        idleMs: number
      }
    }>((await executeSession(["root", "--json", "--database", source], NOW, env)).stdout)
    const { wall } = report
    expect(wall.busyMs + wall.waitingUserMs + wall.idleMs).toBe(wall.wallMs)
    expect(wall.toolBusyMs).toBeLessThanOrEqual(wall.busyMs)
    // The question and the wait before the last user turn are waits for the user.
    expect(wall.waitingUserMs).toBeGreaterThan(MINUTE)
  })

  // covers: session.rollup
  test("requests roll up by agent and model with mean and peak prompt; delegations count resumes", async () => {
    const { source, env } = made()
    const report = json<{
      agentModels: Array<{
        agent: string
        model: string
        requests: number
        tokens: number
        meanPrompt: number
        peakPrompt: number
      }>
      delegations: Array<{ agent: string; delegations: number; resumes: number }>
    }>((await executeSession(["root", "--json", "--database", source], NOW, env)).stdout)
    expect(report.agentModels).toContainEqual(
      expect.objectContaining({
        agent: "build",
        model: "anthropic/opus",
        requests: 3,
        meanPrompt: Math.round((3000 + 3000 + 100) / 3),
        peakPrompt: 3000,
      }),
    )
    expect(report.delegations).toEqual([{ agent: "build", delegations: 2, resumes: 1 }])
  })
})

describe("drivers: temp directories and unknown cost", () => {
  // covers: drivers.temp-scope
  test("sessions in temp directories are left out by default, as in context, and counted", async () => {
    const { source, env } = made()
    const period = ["--from", "2026-12-19", "--to", "2026-12-21", "--database", source]
    const left = json<{ excluded: { temporaryDirectory: number } }>(
      (await executeDrivers(["--json", ...period], NOW, env)).stdout,
    )
    expect(left.excluded.temporaryDirectory).toBe(1)
    const kept = json<{ excluded: { temporaryDirectory: number } }>(
      (await executeDrivers(["--json", "--include-temp", ...period], NOW, env)).stdout,
    )
    expect(kept.excluded.temporaryDirectory).toBe(0)
  })

  // covers: drivers.unknown-cost
  test("without a price file, the USD figures show a dash", async () => {
    const { source, env } = made()
    const text = (
      await executeDrivers(
        ["--database", source, "--from", "2026-12-19", "--to", "2026-12-21"],
        NOW,
        env,
      )
    ).stdout
    expect(text).toContain("Est. –")
    expect(text).not.toContain("$0.00")
  })
})

describe("usage: API-price estimates per group, and with --vs", () => {
  // covers: usage.api-group-estimate
  test("each model and tree group has an estimate; an unpriced one is null, not 0", async () => {
    const { source, env } = made()
    const byModel = json<{ groups: Array<{ apiUsd?: number | null }> }>(
      (
        await executeUsage(
          ["--by", "model", "--all", "--api-pricing", "--json", "--database", source],
          NOW,
          env,
        )
      ).stdout,
    )
    expect(byModel.groups.length).toBeGreaterThan(0)
    expect(byModel.groups.every((group) => group.apiUsd === null)).toBe(true)
    const byTree = json<{ groups: Array<{ apiUsd?: number | null }> }>(
      (
        await executeUsage(
          ["--by", "tree", "--all", "--api-pricing", "--json", "--database", source],
          NOW,
          env,
        )
      ).stdout,
    )
    expect(byTree.groups.every((group) => group.apiUsd === null)).toBe(true)
  })

  // covers: usage.api-compare
  test("--api-pricing works with --vs and adds the estimate to the comparison", async () => {
    const { source, env } = made()
    const report = json<{ compare?: unknown }>(
      (
        await executeUsage(
          [
            "--by",
            "model",
            "--from",
            "2026-12-19",
            "--to",
            "2026-12-21",
            "--vs",
            "previous",
            "--api-pricing",
            "--json",
            "--database",
            source,
          ],
          NOW,
          env,
        )
      ).stdout,
    )
    expect(JSON.stringify(report.compare)).toContain("apiUsd")
  })
})
