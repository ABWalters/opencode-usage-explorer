import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { addMessage, addRequest, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import { runCli } from "../src/standalone/cli.ts"
import type { DriversView } from "../src/standalone/drivers-command.ts"
import { MINUTE } from "../src/shared/time.ts"

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

const at = (minutes: number) => NOW - minutes * MINUTE
const SECRET = "private words that must never be printed"

const call = (name: string, input: Record<string, unknown>, output: string) => ({
  type: "tool",
  name,
  state: { status: "completed", input, content: [{ type: "text", text: output }] },
})

/**
 * A root agent that reads a file, loads a skill, is woken by a subagent after a long idle gap,
 * then compacts; plus one child session and one session under /tmp.
 */
function fixture() {
  const temp = withTempDir("usage-drivers-cli-")
  cleanups.push(temp.cleanup)
  const source = join(temp.dir, "opencode.db")
  const prices = join(temp.dir, "prices.json")
  const rate = { input: 1, cacheRead: 0.1, cacheWrite: 2, output: 10 }
  writeFileSync(prices, JSON.stringify({ "anthropic/opus": rate }))
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(600) })
  addSession(db, "child", { created: at(590), parent: "root" })
  addSession(db, "scratch", { created: at(100) })
  db.run("UPDATE session_v2 SET directory = '/tmp/x' WHERE id = 'scratch'")

  addMessage(db, "root", 1, "user", at(301), { text: SECRET })
  const request = (seq: number, minutes: number, read: number, write: number) =>
    addRequest(db, "root", seq, {
      start: at(minutes),
      input: 0,
      cacheRead: read,
      cacheWrite: write,
      output: 100,
      agent: "lead",
      finish: "tool-calls",
    })
  const first = request(2, 300, 0, 20_000)
  const part = (id: string, ordinal: number, value: unknown) =>
    db.run(
      "INSERT INTO session_part (message_id, session_id, ordinal, type, time_created, time_updated, data) VALUES (?, 'root', ?, 'tool', ?, ?, ?)",
      [id, ordinal, at(300), at(300), JSON.stringify(value)],
    )
  part(first, 0, call("read", { path: "a.ts" }, "x".repeat(10_000)))
  part(first, 1, call("skill", { id: "demo" }, "y".repeat(2000)))
  request(3, 299, 20_000, 6000)
  addMessage(db, "root", 4, "synthetic", at(200), {
    text: SECRET,
    metadata: { source: "subagent" },
  })
  request(5, 199, 0, 26_200)
  addMessage(db, "root", 6, "compaction", at(150), { summary: "z".repeat(1000) })
  request(7, 149, 0, 21_000)

  addRequest(db, "child", 1, { start: at(280), input: 500, cacheRead: 0, cacheWrite: 0 })
  addRequest(db, "scratch", 1, {
    start: at(90),
    input: 700,
    cacheRead: 0,
    cacheWrite: 0,
    agent: "lead",
  })
  db.close()
  return { source, prices }
}

async function run(args: Array<string>) {
  let stdout = ""
  let stderr = ""
  const code = await runCli(["drivers", ...args], {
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

async function report(extra: Array<string> = []) {
  const { source, prices } = fixture()
  const out = await run([
    "--database",
    source,
    "--prices",
    prices,
    "--agent",
    "lead",
    "--roots",
    "--exclude-directory",
    "/tmp",
    "--from",
    "2026-12-19",
    "--to",
    "2026-12-21",
    "--json",
    ...extra,
  ])
  expect(out.stderr).toBe("")
  return { ...out, view: JSON.parse(out.stdout) as DriversView }
}

/** A synthetic database built by `build`, in a temp directory that the test cleans up. */
function sourceWith(build: (db: Database) => void): string {
  const temp = withTempDir("usage-drivers-miss-")
  cleanups.push(temp.cleanup)
  const source = join(temp.dir, "opencode.db")
  const db = createSourceDb(source)
  build(db)
  db.close()
  return source
}

/** A request that re-sends its whole prompt, so the cache rule can judge it a miss. */
const cached = (start: number, cacheWrite: number) => ({
  start,
  input: 0,
  cacheRead: 0,
  cacheWrite,
  agent: "lead",
})

async function missReport(source: string) {
  const out = await run([
    "--database",
    source,
    "--from",
    "2026-12-19",
    "--to",
    "2026-12-21",
    "--json",
  ])
  expect(out.stderr).toBe("")
  return { view: JSON.parse(out.stdout) as DriversView }
}

const named = <T extends { name: string }>(rows: Array<T>, name: string) =>
  rows.find((row) => row.name === name)

describe("drivers", () => {
  test("keeps to the agent, root sessions and directories asked for", async () => {
    const { view } = await report()

    expect(view.sessions).toBe(1)
    expect(view.total.requests).toBe(4)
    expect(view.agents.map((a) => a.name)).toContain("build · child")
  })

  test("splits the whole prompt cost over sources, and carries tool results forward", async () => {
    const { view } = await report()
    const split = view.sources.reduce((sum, s) => sum + s.usd, 0)

    expect(split).toBeCloseTo(view.total.promptUsd, 10)
    expect(view.total.usd).toBeCloseTo(view.total.promptUsd + view.total.outputUsd, 10)
    // The call's input and 10,000 result characters stay in the two prompts before the compaction.
    expect(view.tools.find((t) => t.name === "read")).toMatchObject({
      calls: 1,
      resultChars: 10_000,
      carriedTokens: 2 * (70 + 4100),
    })
    expect(view.skills).toMatchObject([{ id: "demo", loads: 1, chars: 2000 }])
  })

  test("counts what came before the first request only in the starting context", async () => {
    const { source, prices } = fixture()
    const db = new Database(source)
    addSession(db, "fresh", { created: at(80) })
    addMessage(db, "fresh", 1, "user", at(80), { text: "u".repeat(1000) })
    const id = addRequest(db, "fresh", 2, {
      start: at(79),
      input: 1000,
      cacheRead: 0,
      cacheWrite: 0,
      agent: "solo",
    })
    // A row with no time of its own is dated by the message row.
    db.run("UPDATE session_message SET data = json_remove(data, '$.time') WHERE id = ?", [id])
    db.close()

    const out = await run([
      "--database",
      source,
      "--prices",
      prices,
      "--agent",
      "solo",
      "--json",
      "--from",
      "2026-12-19",
      "--to",
      "2026-12-21",
    ])
    const view = JSON.parse(out.stdout) as DriversView

    expect(view.total.requests).toBe(1)
    expect(view.estimateCoverage).toBe(1)
    expect(view.sources.filter((s) => s.tokens > 0)).toMatchObject([
      { source: "starting context", tokens: 1000 },
    ])
  })

  test("names what woke each turn and why the cache was missed", async () => {
    const { view } = await report()

    expect(named(view.wakes, "first message")).toMatchObject({ turns: 1, requests: 2 })
    expect(named(view.wakes, "notice: subagent")).toMatchObject({ turns: 1, quietTurns: 1 })
    expect(view.misses.map((m) => m.name)).toContain("idle · gap >1h · notice: subagent")
    expect(view.compactions.count).toBe(1)
  })

  test("compares both sides of a split, and prints no message text", async () => {
    const split = new Date(at(220)).toISOString()
    const { view, stdout } = await report(["--split", split])

    expect(view.split?.before.total.requests).toBe(2)
    expect(view.split?.after.total.requests).toBe(2)
    expect(stdout).not.toContain(SECRET)
  })

  test("measures a miss's gap from the last request with a prompt", async () => {
    const source = sourceWith((db) => {
      addSession(db, "gap", { created: at(130) })
      addRequest(db, "gap", 1, cached(at(120), 20_000))
      addRequest(db, "gap", 2, { start: at(60), input: 0, cacheRead: 0, cacheWrite: 0 })
      addRequest(db, "gap", 3, cached(at(59), 20_000))
    })

    const { view } = await missReport(source)
    expect(view.misses.map((m) => m.name)).toEqual(["idle · gap >1h · first message"])
  })

  test("takes a system message as a miss notice only when it says the instructions changed", async () => {
    const source = sourceWith((db) => {
      addSession(db, "notice", { created: at(70) })
      addRequest(db, "notice", 1, cached(at(60), 20_000))
      addMessage(db, "notice", 2, "system", at(59), { text: "rules" })
      addRequest(db, "notice", 3, cached(at(58), 20_000))
    })

    const { view } = await missReport(source)
    expect(view.misses.map((m) => m.name)).toEqual(["unexplained · gap <5m · first message"])
  })

  test("counts requests of a model without a price, and rejects a bad price file", async () => {
    const { source } = fixture()
    const unpriced = await run([
      "--database",
      source,
      "--from",
      "2026-12-19",
      "--to",
      "2026-12-21",
      "--include-temp",
    ])
    expect(unpriced.stdout).toContain("requests 6 (6 without a price)")

    const bad = await run(["--database", source, "--prices", source])
    expect(bad.code).toBe(2)
    expect(bad.stderr).toContain("is not a price file")
  })
})
