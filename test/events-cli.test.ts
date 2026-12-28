import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { join } from "node:path"
import { addMessage, addNotice, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { assistant, shell, subagentCall, toolCall } from "./session-tree-kit.ts"
import { executeEvents } from "../src/standalone/events-command.ts"
import { SECOND } from "../src/shared/time.ts"

/** One event row as `events --json` prints it; the header is the first line. */
type Row = Record<string, unknown> & { type: string }

/**
 * A synthetic tree: `root` with a user message (containing a secret), two subagent calls to one
 * child, an edit, a doc write, two typechecks with no edit between them, and a compaction; `child`
 * runs one shell command; `scratch` runs in a temp directory. Every value is invented.
 */
function fixture() {
  const temp = withTempDir("events-cli-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(130), project: "/work/gamma" })
  addSession(db, "child", { parent: "root", created: at(95), project: "/work/gamma" })
  addSession(db, "scratch", { created: at(96), project: "/tmp/x" })
  db.run("UPDATE session_v2 SET directory = '/tmp/x' WHERE id = 'scratch'")
  // A user message keeps its text in `text`, as OpenCode writes it; no agent is recorded.
  addMessage(db, "root", 1, "user", at(120), {
    time: { created: at(120) },
    text: "Fix the parser. token=SECRET_VALUE_123",
  })
  assistant(db, "root", 2, {
    start: at(118),
    completed: at(117),
    input: 1000,
    output: 100,
    cacheRead: 2000,
    cost: 0.4,
    content: [shell(at(117), 60 * SECOND, "pnpm test"), { type: "text", text: "All green." }],
  })
  assistant(db, "root", 3, {
    start: at(100),
    completed: at(99),
    input: 3000,
    output: 50,
    cost: 0.6,
    content: [subagentCall(at(100), 10 * SECOND)],
  })
  assistant(db, "root", 4, {
    start: at(90),
    completed: at(89),
    input: 800,
    output: 20,
    cost: 0.1,
    content: [subagentCall(at(90), 5 * SECOND)],
  })
  assistant(db, "root", 5, {
    start: at(80),
    completed: at(79),
    input: 100,
    output: 10,
    cost: 0.01,
    content: [
      toolCall(
        "edit",
        { filePath: "src/app.ts", oldString: "a\nb", newString: "c\nd\ne" },
        at(80),
        1000,
      ),
    ],
  })
  assistant(db, "root", 6, {
    start: at(70),
    completed: at(69),
    input: 100,
    output: 10,
    cost: 0.01,
    content: [toolCall("write", { filePath: "docs/readme.md", content: "one\ntwo" }, at(70), 500)],
  })
  assistant(db, "root", 7, {
    start: at(60),
    completed: at(59),
    input: 500,
    cacheRead: 1500,
    output: 10,
    cost: 0.2,
    content: [shell(at(60), 20 * SECOND, "pnpm typecheck")],
  })
  assistant(db, "root", 8, {
    start: at(50),
    completed: at(49),
    input: 500,
    cacheRead: 1500,
    output: 10,
    cost: 0.2,
    content: [shell(at(50), 20 * SECOND, "pnpm typecheck")],
  })
  addMessage(db, "root", 9, "compaction", at(40), {
    time: { created: at(40), completed: at(39) },
    model: { providerID: "anthropic", id: "opus" },
    cost: 0.05,
    tokens: { input: 300, output: 40, reasoning: 0, cache: { read: 0, write: 0 } },
  })
  addNotice(db, "root", 10, "user", at(30))
  assistant(db, "child", 1, {
    start: at(95),
    completed: at(94),
    input: 400,
    output: 20,
    cost: 0.125,
    agent: "explore",
    provider: "openai",
    model: "gpt",
    content: [shell(at(94), 3 * SECOND, "git status")],
  })
  assistant(db, "scratch", 1, { start: at(95), completed: at(94), input: 200, output: 10, cost: 0 })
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

/** Runs `events` and returns the header and the rows, each parsed from one line. */
async function run(args: Array<string>, env: Record<string, string>) {
  const { stdout, exitCode } = await executeEvents(args, NOW, env)
  expect(exitCode).toBe(0)
  const [header, ...rows] = stdout
    .trimEnd()
    .split("\n")
    .map((line) => json<Row>(line))
  return { header: header ?? { type: "missing" }, rows, stdout }
}

const ofType = (rows: Array<Row>, type: string) => rows.filter((row) => row.type === type)

describe("events: one JSON object per line, after a versioned header", () => {
  // covers: events.lines
  test("the header names the period, the text mode and the temp sessions left out", async () => {
    const { source, env } = made()
    const { header, stdout } = await run(["--database", source], env)
    expect(header).toMatchObject({
      type: "header",
      schemaVersion: 1,
      text: "off",
      includeTemp: false,
      excluded: { temporaryDirectory: 1 },
    })
    // Each line parses on its own; no line holds a second JSON object.
    for (const line of stdout.trimEnd().split("\n")) {
      expect(() => json<unknown>(line)).not.toThrow()
    }
  })

  // covers: events.rows
  test("every row carries its tree, parent, depth and agent", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source], env)
    const childRequest = rows.find((row) => row.type === "request" && row.session === "child")
    expect(childRequest).toMatchObject({
      root: "root",
      parent: "root",
      depth: 1,
      agent: "explore",
      model: "openai/gpt",
    })
    const rootRequest = rows.find((row) => row.type === "request" && row.session === "root")
    expect(rootRequest).toMatchObject({ root: "root", parent: null, depth: 0, agent: "build" })
    expect(rootRequest?.requestId).toEqual(expect.any(String))
    expect(rootRequest?.tokens).toEqual({
      input: 1000,
      output: 100,
      reasoning: 0,
      cacheRead: 2000,
      cacheWrite: 0,
    })
  })

  // covers: events.excludes-temp
  test("sessions in temp directories are left out, and --include-temp counts them", async () => {
    const { source, env } = made()
    const without = await run(["--database", source], env)
    expect(without.rows.some((row) => row.session === "scratch")).toBe(false)
    const withTemp = await run(["--database", source, "--include-temp"], env)
    expect(withTemp.rows.some((row) => row.session === "scratch")).toBe(true)
    expect(withTemp.header.excluded).toEqual({ temporaryDirectory: 0 })
  })
})

describe("events: tool calls, edits, subagent calls and compactions", () => {
  // covers: events.tool-rows
  test("a shell call names its group and check kind; a repeat and an unchanged-tree check are judged", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source], env)
    const tests = ofType(rows, "tool").filter((row) => row.group === "pnpm test")
    expect(tests).toHaveLength(1)
    expect(tests[0]).toMatchObject({ checkKind: "test", status: "ok", repeat: false })
    const typechecks = ofType(rows, "tool").filter((row) => row.group === "pnpm typecheck")
    expect(typechecks.map((row) => row.checkKind)).toEqual(["typecheck", "typecheck"])
    // The first typecheck ran after the edits; the second has no edit between it and the first.
    expect(typechecks.map((row) => row.unchangedTree)).toEqual([false, true])
    expect(typechecks.map((row) => row.repeat)).toEqual([false, true])
    expect(ofType(rows, "tool").find((row) => row.group === "git status")).toMatchObject({
      checkKind: null,
      unchangedTree: null,
    })
  })

  // covers: events.check-kind
  test("the same check in two workdirs is two checks, and a rerun in one workdir is unchanged", async () => {
    const temp = withTempDir("events-workdir-")
    cleanups.push(temp.cleanup)
    const source = join(temp.dir, "opencode.db")
    const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
    const db = createSourceDb(source)
    addSession(db, "root", { created: at(130), project: "/work/delta" })
    const runIn = (seq: number, created: number, workdir: string) =>
      assistant(db, "root", seq, {
        start: created,
        completed: created - 1,
        input: 100,
        output: 10,
        cost: 0.1,
        content: [toolCall("shell", { command: "pnpm test", workdir }, created, 1000)],
      })
    runIn(1, at(100), "/work/delta/a")
    runIn(2, at(110), "/work/delta/b")
    runIn(3, at(120), "/work/delta/a")
    db.close()
    const { rows } = await run(["--database", source], env)
    const tests = ofType(rows, "tool").filter((row) => row.group === "pnpm test")
    expect(tests.map((row) => row.checkKind)).toEqual(["test", "test", "test"])
    // Workdir a, then b: a different key, so b is not unchanged. A rerun in a is unchanged.
    expect(tests.map((row) => row.unchangedTree)).toEqual([false, false, true])
  })

  // covers: events.edit-rows
  test("edits say whether code or docs changed and how many lines", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source], env)
    const edits = ofType(rows, "edit")
    expect(edits.map((row) => [row.tool, row.kind, row.changedLines])).toEqual([
      ["edit", "code", 5],
      ["write", "doc", 2],
    ])
    // The path only comes with --text.
    expect(edits[0]).not.toHaveProperty("path")
  })

  // covers: events.subagent-rows
  test("a subagent call names its target, child and whether it resumed the child", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source], env)
    const calls = ofType(rows, "subagent")
    expect(calls.map((row) => [row.targetAgent, row.childId, row.resume])).toEqual([
      ["explore", "child", false],
      ["explore", "child", true],
    ])
  })

  // covers: events.compaction-rows
  test("a compaction names its model and the prompt size it followed", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source], env)
    const [compaction] = ofType(rows, "compaction")
    expect(compaction).toMatchObject({
      model: "anthropic/opus",
      // The request before it: 500 input, 1500 cache read, 0 cache write.
      promptBefore: 2000,
      tokens: 340,
      // Completed a minute after it started.
      durationMs: 60_000,
    })
  })
})

describe("events: text is off by default, and on request it is masked and clipped", () => {
  // covers: events.no-text-by-default
  test("no command, path, message or error text is printed by default", async () => {
    const { source, env } = made()
    const { stdout } = await run(["--database", source], env)
    // The group (`pnpm test`) shows by default; the text of the message and the input does not.
    expect(stdout).toContain('"group":"pnpm test"')
    expect(stdout).not.toContain("Fix the parser")
    expect(stdout).not.toContain("All green")
    expect(stdout).not.toContain("src/app.ts")
    expect(stdout).not.toContain("SECRET_VALUE_123")
  })

  // covers: events.text-on-request
  test("--text adds the message text and the input, masked; --full-text adds them whole", async () => {
    const { source, env } = made()
    const clipped = await run(["--database", source, "--text"], env)
    expect(clipped.header.text).toBe("clipped")
    const user = ofType(clipped.rows, "user")[0]
    expect(user?.text).toBe("Fix the parser. token=***")
    expect(clipped.stdout).not.toContain("SECRET_VALUE_123")
    const shellRow = ofType(clipped.rows, "tool").find((row) => row.group === "pnpm test")
    expect(shellRow?.input).toBe("pnpm test")
    const assistantRow = ofType(clipped.rows, "assistant")[0]
    expect(assistantRow).toMatchObject({ finish: "stop", text: "All green." })
    const full = await run(["--database", source, "--full-text"], env)
    expect(full.header.text).toBe("full")
    expect(ofType(full.rows, "edit")[0]?.path).toBe("src/app.ts")
  })

  // covers: events.text-clipped
  test("clipped text cuts at 300 characters and keeps its full length", async () => {
    const long = "x".repeat(400)
    const { source, env } = made()
    const db = new Database(source)
    addMessage(db, "root", 11, "user", at(20), { time: { created: at(20) }, text: long })
    db.close()
    const clipped = await run(["--database", source, "--text"], env)
    const row = ofType(clipped.rows, "user").find((item) => item.chars === 400)
    expect(String(row?.text)).toHaveLength(301)
    expect(String(row?.text).endsWith("…")).toBe(true)
    const full = await run(["--database", source, "--full-text"], env)
    expect(ofType(full.rows, "user").find((item) => item.chars === 400)?.text).toBe(long)
  })
})

describe("events: filters", () => {
  // covers: events.filters
  test("--type, --agent and --session narrow the rows; a bad --type fails", async () => {
    const { source, env } = made()
    const onlyEdits = await run(["--database", source, "--type", "edit"], env)
    expect(new Set(onlyEdits.rows.map((row) => row.type))).toEqual(new Set(["edit"]))
    const explore = await run(["--database", source, "--agent", "explore"], env)
    expect(explore.rows.every((row) => row.agent === "explore")).toBe(true)
    const childTree = await run(["--database", source, "--session", "child", "--type", "tool"], env)
    expect(childTree.rows.every((row) => row.root === "root")).toBe(true)
    expect(childTree.rows.some((row) => row.session === "child")).toBe(true)
    await expect(executeEvents(["--type", "nope"], NOW, env)).rejects.toThrow("--type must be")
  })
})
