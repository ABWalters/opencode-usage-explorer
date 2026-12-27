import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addMessage, addNotice, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import type { Database } from "bun:sqlite"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { MINUTE, SECOND } from "../src/shared/time.ts"
import { commandHash } from "../src/model/tool-time.ts"
import { executeSession } from "../src/standalone/session-command.ts"
import { executeSessions } from "../src/standalone/sessions-command.ts"
import { executeUsage } from "../src/standalone/usage-command.ts"
import { executeDrivers } from "../src/standalone/drivers-command.ts"
import { UsageArgumentError } from "../src/standalone/period.ts"

/**
 * A synthetic session tree, every number and time known by hand. `root` runs a shell command twice
 * (the same command both times), compacts once, delegates to `child` (an explore agent that reads
 * one file), gets a child result, and has a user turn 19 minutes after its last work. Its second
 * request has no recorded cost, so it is unpriced. Titles, commands and paths are invented.
 */
const COMMAND = "pnpm test"

type Assistant = {
  start: number
  completed: number
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  cost: number
  agent?: string
  provider?: string
  model?: string
  content?: Array<unknown>
}

function assistant(db: Database, session: string, seq: number, opts: Assistant) {
  addMessage(db, session, seq, "assistant", opts.start, {
    time: { created: opts.start, completed: opts.completed },
    model: { providerID: opts.provider ?? "anthropic", id: opts.model ?? "opus" },
    agent: opts.agent ?? "build",
    finish: "stop",
    cost: opts.cost,
    tokens: {
      input: opts.input,
      output: opts.output,
      reasoning: 0,
      cache: { read: opts.cacheRead ?? 0, write: opts.cacheWrite ?? 0 },
    },
    content: opts.content ?? [],
  })
}

/** A tool call as OpenCode stores it inline: its name, its input and its run time. */
const toolCall = (name: string, input: Record<string, unknown>, created: number, ms: number) => ({
  type: "tool",
  name,
  state: { status: "completed", input },
  time: { created, ran: created, completed: created + ms },
})

const shell = (created: number, ms: number) => toolCall("shell", { command: COMMAND }, created, ms)

const subagent = (created: number, ms: number) => ({
  type: "tool",
  name: "subagent",
  state: {
    status: "completed",
    input: { agent: "explore", description: "Find the test setup" },
    metadata: { sessionID: "child" },
  },
  time: { created, ran: created, completed: created + ms },
})

function fixture() {
  const temp = withTempDir("session-diagnosis-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(60), project: "/work/alpha" })
  addSession(db, "child", { parent: "root", created: at(26), project: "/work/alpha" })
  addNotice(db, "root", 1, "user", at(60))
  assistant(db, "root", 2, {
    start: at(59),
    completed: at(59) + MINUTE,
    input: 1000,
    output: 100,
    cacheWrite: 500,
    cost: 0.5,
    content: [shell(at(59) + 5 * SECOND, 30 * SECOND)],
  })
  addMessage(db, "root", 3, "compaction", at(40), {
    cost: 0.2,
    tokens: { input: 300, output: 50, reasoning: 0, cache: { read: 0, write: 0 } },
  })
  assistant(db, "root", 4, {
    start: at(30),
    completed: at(30) + MINUTE,
    input: 800,
    output: 50,
    cacheRead: 2000,
    cost: 0,
    content: [shell(at(30) + SECOND, 10 * SECOND), subagent(at(30) + 2 * SECOND, 40 * SECOND)],
  })
  assistant(db, "child", 1, {
    start: at(25),
    completed: at(25) + SECOND,
    input: 400,
    output: 20,
    cost: 0.125,
    agent: "explore",
    provider: "openai",
    model: "gpt",
    content: [toolCall("read", { filePath: "a/b.ts" }, at(25) + SECOND, 500)],
  })
  addNotice(db, "root", 5, "synthetic", at(20), { source: "subagent" })
  addNotice(db, "root", 6, "user", at(10))
  assistant(db, "root", 7, {
    start: at(9),
    completed: at(9) + SECOND,
    input: 100,
    output: 10,
    cost: 0.01,
  })
  db.close()
  return {
    source,
    env,
    cleanup: temp.cleanup,
  }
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

type Member = {
  id: string
  parentId: string | null
  requests: number
  tokens: number
  recordedUsd: number
  agent: string | null
  models: Array<string>
  start: string | null
  end: string | null
  unpriced: number
  toolMs: number
  compactions: number
}

type Tree = {
  totals: {
    requests: number
    recordedUsd: number
    unpriced: number
    toolMs: number
    compaction: { count: number; recordedUsd: number; tokens: number }
  }
  compaction: { count: number; recordedUsd: number; tokens: number }
  sessions: Array<Member>
}

type Entry = {
  kind: string
  session: string
  at: string
  waitMs?: number
  durationMs?: number
  tool?: string
  unpriced?: boolean
}

type Timeline = { entries: Array<Entry>; truncated: boolean }

describe("session shows who ran, when, and what it cost", () => {
  // covers: usage.cli-session, usage.cli-report-json
  test("each member's agent, models, start, end, tool time and compactions", async () => {
    const { source, env } = made()
    const report = json<Tree>(
      (await executeSession(["root", "--json", "--database", source], NOW, env)).stdout,
    )
    const [root, child] = report.sessions
    expect(root).toMatchObject({
      id: "root",
      agent: "build",
      models: ["anthropic/opus"],
      requests: 3,
      tokens: 4560,
      unpriced: 1,
      toolMs: 40 * SECOND,
      compactions: 1,
      start: new Date(at(59)).toISOString(),
      end: new Date(at(9) + SECOND).toISOString(),
    })
    expect(root?.recordedUsd).toBeCloseTo(0.51, 9)
    expect(child).toMatchObject({
      id: "child",
      parentId: "root",
      agent: "explore",
      models: ["openai/gpt"],
      unpriced: 0,
      toolMs: 500,
      compactions: 0,
      start: new Date(at(25)).toISOString(),
      end: new Date(at(25) + SECOND).toISOString(),
    })
  })

  // covers: usage.cli-unpriced, usage.cli-compactions
  test("unpriced requests and compaction cost are totals of their own, outside recorded USD", async () => {
    const { source, env } = made()
    const report = json<Tree>(
      (await executeSession(["root", "--json", "--database", source], NOW, env)).stdout,
    )
    // Recorded USD excludes the compaction's $0.20: 0.50 + 0.01 + 0.125.
    expect(report.totals.recordedUsd).toBeCloseTo(0.635, 9)
    expect(report.totals.unpriced).toBe(1)
    expect(report.totals.toolMs).toBe(40 * SECOND + 500)
    expect(report.compaction).toEqual({ count: 1, recordedUsd: 0.2, tokens: 350 })
  })

  test("text names the unpriced count, tool time and compaction cost apart", async () => {
    const { source, env } = made()
    const text = (await executeSession(["root", "--database", source], NOW, env)).stdout
    expect(text).toContain("Unpriced requests 1 · Tool time")
    expect(text).toContain("Compactions 1: $0.20 recorded, outside totals")
  })
})

describe("session --timeline lists the tree in time order, with no message text", () => {
  // covers: usage.cli-session-timeline
  test("entries in order: requests, tool calls, compactions, child results and user waits", async () => {
    const { source, env } = made()
    const timeline = json<Timeline>(
      (await executeSession(["root", "--timeline", "--json", "--database", source], NOW, env))
        .stdout,
    )
    expect(timeline.entries.map((entry) => entry.kind)).toEqual([
      "user",
      "request",
      "tool",
      "compaction",
      "request",
      "tool",
      "tool",
      "request",
      "tool",
      "child",
      "user",
      "request",
    ])
    const firstRequest = timeline.entries[1]
    expect(firstRequest).toMatchObject({ kind: "request", durationMs: MINUTE })
    expect(timeline.entries[2]).toMatchObject({
      kind: "tool",
      tool: "shell",
      durationMs: 30 * SECOND,
    })
    expect(
      timeline.entries.find((entry) => entry.kind === "request" && entry.unpriced),
    ).toBeDefined()
    expect(timeline.entries.some((entry) => entry.tool === "subagent")).toBe(true)
    // The second turn arrives 10 minutes ago. The root's last work ended one minute after its
    // request 30 minutes ago began, so the session sat idle for 20 minutes less that minute.
    const turn = timeline.entries.filter((entry) => entry.kind === "user")[1]
    expect(turn?.waitMs).toBe(19 * MINUTE)
    expect(timeline.entries[0]?.waitMs).toBe(0)
    expect(timeline.truncated).toBe(false)
  })

  // covers: usage.cli-session-timeline
  test("prints no command text, tool input or message text", async () => {
    const { source, env } = made()
    const text = (await executeSession(["root", "--timeline", "--database", source], NOW, env))
      .stdout
    expect(text).not.toContain(COMMAND)
    expect(text).not.toContain("Find the test setup")
    expect(text).not.toContain("a/b.ts")
    expect(text).toContain("waited 19m")
  })

  // covers: usage.cli-session-timeline
  test("--limit keeps the first entries and says it cut the rest", async () => {
    const { source, env } = made()
    const timeline = json<Timeline>(
      (
        await executeSession(
          ["root", "--timeline", "--limit", "3", "--json", "--database", source],
          NOW,
          env,
        )
      ).stdout,
    )
    expect(timeline.entries).toHaveLength(3)
    expect(timeline.truncated).toBe(true)
  })
})

describe("usage and sessions count unpriced requests and compactions", () => {
  // covers: usage.cli-report-json, usage.cli-unpriced, usage.cli-compactions
  test("usage: unpriced per group and in the totals, compactions beside them", async () => {
    const { source, env } = made()
    const report = json<{
      totals: { recordedUsd: number; unpriced: number }
      groups: Array<{ key: string; unpriced: number }>
      compaction: { count: number; recordedUsd: number; tokens: number }
    }>((await executeUsage(["--json", "--database", source], NOW, env)).stdout)
    expect(report.totals.recordedUsd).toBeCloseTo(0.635, 9)
    expect(report.totals.unpriced).toBe(1)
    expect(report.groups.find((group) => group.key === "anthropic/opus")?.unpriced).toBe(1)
    expect(report.groups.find((group) => group.key === "openai/gpt")?.unpriced).toBe(0)
    expect(report.compaction).toEqual({ count: 1, recordedUsd: 0.2, tokens: 350 })
  })

  test("sessions: unpriced per tree and in the totals", async () => {
    const { source, env } = made()
    const report = json<{
      totals: { unpriced: number }
      compaction: { count: number }
      sessions: Array<{ id: string; unpriced: number }>
    }>((await executeSessions(["--json", "--database", source], NOW, env)).stdout)
    expect(report.totals.unpriced).toBe(1)
    expect(report.compaction.count).toBe(1)
    expect(report.sessions[0]).toMatchObject({ id: "root", unpriced: 1 })
  })
})

describe("drivers --tool-time: run time, slowest calls and repeated commands by hash", () => {
  // covers: drivers.cli-tool-time
  test("sums run time per tool, leaves subagent calls out, and hashes repeated commands", async () => {
    const { source } = made()
    const report = json<{
      toolTime: {
        calls: number
        totalMs: number
        byTool: Array<{ tool: string; calls: number; totalMs: number; maxMs: number }>
        slowest: Array<{ session: string; tool: string; ms: number }>
        repeated: Array<{ tool: string; hash: string; calls: number; totalMs: number }>
      }
    }>((await executeDrivers(["--tool-time", "--json", "--database", source], NOW)).stdout)
    expect(report.toolTime.calls).toBe(3)
    expect(report.toolTime.totalMs).toBe(40 * SECOND + 500)
    expect(report.toolTime.byTool[0]).toMatchObject({
      tool: "shell",
      calls: 2,
      totalMs: 40 * SECOND,
      maxMs: 30 * SECOND,
    })
    expect(report.toolTime.slowest[0]).toMatchObject({
      session: "root",
      tool: "shell",
      ms: 30 * SECOND,
    })
    expect(report.toolTime.repeated).toEqual([
      { tool: "shell", hash: commandHash(COMMAND), calls: 2, totalMs: 40 * SECOND },
    ])
  })

  test("the text view never prints the command", async () => {
    const { source } = made()
    const text = (await executeDrivers(["--tool-time", "--database", source], NOW)).stdout
    const block = text.slice(text.indexOf("Tool time:"))
    expect(block).toContain("Tool time: 3 calls")
    expect(block).toContain(commandHash(COMMAND))
    expect(block).not.toContain(COMMAND)
  })

  test("--tool-time cannot be combined with a comparison or a split", async () => {
    const { source } = made()
    await expect(
      executeDrivers(["--tool-time", "--vs", "previous", "--database", source], NOW),
    ).rejects.toThrow(UsageArgumentError)
    await expect(
      executeDrivers(["--tool-time", "--split", "2026-12-20T11:00", "--database", source], NOW),
    ).rejects.toThrow(UsageArgumentError)
  })
})
