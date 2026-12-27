import { afterEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { statSync } from "node:fs"
import { join } from "node:path"
import { addMessage, addNotice, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { SECOND } from "../src/shared/time.ts"
import { executeDrivers } from "../src/standalone/drivers-command.ts"
import { executeSession } from "../src/standalone/session-command.ts"
import { assistant, COMMAND, hashWith, shell, toolCall } from "./session-tree-kit.ts"

/**
 * A synthetic tree that exercises the rules of the session diagnosis: a fork that copies its
 * parent's earlier messages, a long request with a user turn inside it, a question put to the user,
 * an unfinished shell call, and a subagent that runs a different agent's shell command.
 * Every time is known by hand, measured in minutes before NOW.
 */
function fixture() {
  const temp = withTempDir("session-rules-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(120), project: "/work/beta" })
  addSession(db, "fork", { parent: "root", fork: "root", created: at(50), project: "/work/beta" })
  addSession(db, "explorer", { parent: "root", created: at(35), project: "/work/beta" })
  addNotice(db, "root", 1, "user", at(120))
  // A request that runs for 98 minutes, with a user turn inside it.
  assistant(db, "root", 2, {
    start: at(118),
    completed: at(20),
    input: 1000,
    output: 100,
    cost: 0.3,
    content: [shell(at(118) + SECOND, 10 * SECOND)],
  })
  addMessage(db, "root", 3, "compaction", at(100), {
    cost: 0.2,
    tokens: { input: 300, output: 50, reasoning: 0, cache: { read: 0, write: 0 } },
  })
  addNotice(db, "root", 4, "user", at(40))
  assistant(db, "root", 5, {
    start: at(16),
    completed: at(14),
    input: 100,
    output: 10,
    cost: 0.01,
    content: [toolCall("question", { questions: [] }, at(15), 60 * SECOND)],
  })
  assistant(db, "root", 6, {
    start: at(12),
    completed: at(11),
    input: 100,
    output: 10,
    cost: 0.01,
    content: [shell(at(12) + SECOND)],
  })
  // The fork copies its parent's compaction and an earlier call, both dated before it began.
  addMessage(db, "fork", 1, "compaction", at(100), {
    cost: 0.2,
    tokens: { input: 300, output: 50, reasoning: 0, cache: { read: 0, write: 0 } },
  })
  assistant(db, "fork", 2, {
    start: at(90),
    completed: at(89),
    input: 1000,
    output: 100,
    cost: 0.3,
    content: [shell(at(90) + SECOND, 99 * SECOND)],
  })
  assistant(db, "fork", 3, { start: at(45), completed: at(44), input: 100, output: 10, cost: 0.1 })
  assistant(db, "explorer", 1, {
    start: at(34),
    completed: at(33),
    input: 100,
    output: 10,
    cost: 0.05,
    agent: "explore",
    provider: "openai",
    model: "gpt",
    content: [shell(at(34) + SECOND, 4 * SECOND, "rg notes")],
  })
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

describe("forks: inherited copies are not the fork's own work", () => {
  // covers: session.fork-cutoff
  test("a compaction a fork inherited is reported once, and its inherited calls are left out", async () => {
    const { source, env } = made()
    const session = json<{
      compaction: { count: number; recordedUsd: number; tokens: number }
    }>((await executeSession(["root", "--json", "--database", source], NOW, env)).stdout)
    expect(session.compaction).toEqual({ count: 1, recordedUsd: 0.2, tokens: 350 })

    const tool = json<{ toolTime: { calls: number; totalMs: number } }>(
      (await executeDrivers(["--tool-time", "--json", "--database", source], NOW, env)).stdout,
    )
    // Root's 10s shell, root's unfinished shell and the explorer's shell. The fork's copy is out.
    expect(tool.toolTime.calls).toBe(3)
    expect(tool.toolTime.totalMs).toBe(14 * SECOND)
  })
})

describe("user waits: work that covers a moment leaves no wait", () => {
  // covers: session.timeline-wait
  test("a turn inside a long request waits 0, and child sessions have no user waits", async () => {
    const { source, env } = made()
    const timeline = json<{
      entries: Array<{ kind: string; session: string; waitMs?: number }>
    }>(
      (await executeSession(["root", "--timeline", "--json", "--database", source], NOW, env))
        .stdout,
    )
    const turns = timeline.entries.filter((entry) => entry.kind === "user")
    expect(turns.map((turn) => turn.waitMs)).toEqual([0, 0])
    expect(turns.every((turn) => turn.session === "root")).toBe(true)
  })
})

describe("drivers --tool-time: scope, unfinished calls, questions and keyed hashes", () => {
  // covers: drivers.agent-tool-time
  test("--agent keeps only that agent's calls in tool time", async () => {
    const { source, env } = made()
    const tool = json<{ toolTime: { calls: number; totalMs: number } }>(
      (
        await executeDrivers(
          ["--tool-time", "--agent", "explore", "--json", "--database", source],
          NOW,
          env,
        )
      ).stdout,
    )
    expect(tool.toolTime).toMatchObject({ calls: 1, totalMs: 4 * SECOND })
  })

  // covers: drivers.unfinished-calls
  test("an unfinished call has its own status and no run time; questions are a separate wait", async () => {
    const { source, env } = made()
    const tool = json<{
      toolTime: {
        unfinished: number
        questionMs: number
        slowest: Array<{ tool: string; runMs: number | null; status: string }>
      }
    }>((await executeDrivers(["--tool-time", "--json", "--database", source], NOW, env)).stdout)
    expect(tool.toolTime.unfinished).toBe(1)
    expect(tool.toolTime.questionMs).toBe(60 * SECOND)
    expect(tool.toolTime.slowest[0]).toMatchObject({
      tool: "shell",
      runMs: null,
      status: "unfinished",
    })
  })

  // covers: drivers.command-hash-key
  test("repeated commands are keyed: the hash is not a plain SHA-256 and the key is private", async () => {
    const { source, env } = made()
    const tool = json<{ toolTime: { repeated: Array<{ hash: string; calls: number }> } }>(
      (await executeDrivers(["--tool-time", "--json", "--database", source], NOW, env)).stdout,
    )
    const plain = createHash("sha256").update(COMMAND).digest("hex").slice(0, 12)
    expect(tool.toolTime.repeated[0]?.hash).toBe(hashWith(env, COMMAND))
    expect(tool.toolTime.repeated[0]?.hash).not.toBe(plain)
    const keyPath = join(env.XDG_CACHE_HOME, "usage-explorer", "tool-hash.key")
    expect(statSync(keyPath).mode & 0o777).toBe(0o600)
    expect(statSync(keyPath).size).toBe(32)
  })
})

describe("drivers text: shell commands show only their first binary", () => {
  // covers: drivers.cli-no-content
  test("a shell command is named by its binary, not its subcommand or arguments", async () => {
    const { source, env } = made()
    const text = (await executeDrivers(["--database", source], NOW, env)).stdout
    expect(text).toContain("shell: pnpm")
    expect(text).not.toContain("pnpm test")
  })
})
