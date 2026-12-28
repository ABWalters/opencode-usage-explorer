import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addMessage, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { assistant, shell, subagentCall } from "./session-tree-kit.ts"
import { executeEvents } from "../src/standalone/events-command.ts"
import { SECOND } from "../src/shared/time.ts"

/** One event row; the header is the first line of the output and is not a row. */
type Row = Record<string, unknown> & { type: string; session: string }

/** Minutes on a clock where a larger number is later: `clock(300)` is before `clock(310)`. */
const clock = (minute: number) => at(1000 - minute)

/**
 * A synthetic tree, written the way OpenCode writes it: user text in `text`, a patch with file
 * metadata, a failing call with a long error, a fork whose first message is a copy of its parent's,
 * and a temp-directory session. Every value is invented.
 */
function fixture() {
  const temp = withTempDir("events-review-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: clock(300), project: "/work/gamma" })
  addSession(db, "child", { parent: "root", created: clock(330), project: "/work/gamma" })
  addSession(db, "fork", { fork: "root", created: clock(150), project: "/work/gamma" })
  addSession(db, "scratch", { created: clock(295), project: "/tmp/eval" })
  db.run("UPDATE session_v2 SET directory = '/tmp/eval' WHERE id = 'scratch'")

  addMessage(db, "root", 1, "user", clock(310), {
    time: { created: clock(310) },
    text: "Run the checks",
  })
  assistant(db, "root", 2, {
    start: clock(320),
    completed: clock(319),
    input: 100,
    output: 10,
    cost: 0.1,
    content: [
      shell(clock(320), SECOND, "pnpm typecheck"),
      { type: "text", text: "Typecheck first." },
    ],
  })
  assistant(db, "root", 3, {
    start: clock(330),
    completed: clock(329),
    input: 100,
    output: 10,
    cost: 0.1,
    content: [subagentCall(clock(330), 5 * SECOND)],
  })
  // The child edits a doc with patch; the parent's checks below count that edit, as a tree.
  assistant(db, "child", 1, {
    start: clock(331),
    completed: clock(332),
    input: 100,
    output: 10,
    cost: 0.1,
    agent: "explore",
    content: [
      {
        type: "tool",
        name: "patch",
        state: {
          status: "completed",
          input: {},
          metadata: {
            files: [{ file: "src/a.ts", additions: 2, deletions: 1 }],
          },
        },
        time: { created: clock(331), ran: clock(331), completed: clock(331) + SECOND },
      },
    ],
  })
  assistant(db, "root", 4, {
    start: clock(340),
    completed: clock(339),
    input: 100,
    output: 10,
    cost: 0.1,
    content: [shell(clock(340), SECOND, "pnpm typecheck")],
  })
  assistant(db, "root", 5, {
    start: clock(345),
    completed: clock(344),
    input: 100,
    output: 10,
    cost: 0.1,
    content: [
      shell(clock(345), SECOND, "pnpm typecheck"),
      shell(clock(345) + 1, SECOND, "test -f src/a.ts"),
      shell(clock(345) + 2, SECOND, "grep test README.md"),
      shell(clock(345) + 3, SECOND, "CI=1 pnpm test"),
      shell(clock(345) + 4, SECOND, "cd api && pnpm typecheck"),
    ],
  })
  const failing = {
    type: "tool",
    name: "shell",
    state: {
      status: "error",
      input: { command: "make build" },
      error: { message: "E".repeat(400) },
    },
    time: { created: clock(370), ran: clock(370), completed: clock(370) + 50 },
  }
  assistant(db, "root", 6, {
    start: clock(370),
    completed: clock(369),
    input: 100,
    output: 10,
    cost: 0.1,
    content: [failing],
  })
  addMessage(db, "root", 7, "user", clock(380), {
    time: { created: clock(380) },
    text: "y".repeat(5000),
  })
  assistant(db, "root", 8, {
    start: clock(390),
    completed: clock(389),
    input: 100,
    output: 10,
    cost: 0.1,
    content: [shell(clock(390), SECOND, `echo ${"z".repeat(400)}`)],
  })
  // A compaction with no completion time: its duration is unknown.
  addMessage(db, "root", 9, "compaction", clock(360), {
    time: { created: clock(360) },
    model: { providerID: "anthropic", id: "opus" },
    cost: 0,
    tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
  })

  // The fork's first message is a copy of the parent's, dated before the fork began.
  addMessage(db, "fork", 1, "user", clock(100), {
    time: { created: clock(100) },
    text: "copied intro",
  })
  addMessage(db, "fork", 2, "user", clock(160), {
    time: { created: clock(160) },
    text: "fork's own ask",
  })
  assistant(db, "fork", 3, {
    start: clock(170),
    completed: clock(169),
    input: 10,
    output: 5,
    cost: 0,
    content: [{ type: "text", text: "fork reply" }],
  })

  // An edit as OpenCode writes it: the path in the input, and the added and deleted lines per file
  // in the metadata's `files` list.
  assistant(db, "root", 10, {
    start: clock(400),
    completed: clock(399),
    input: 10,
    output: 5,
    cost: 0,
    content: [
      {
        type: "tool",
        name: "edit",
        state: {
          status: "completed",
          input: { path: "docs/b.md", oldString: "a", newString: "b" },
          metadata: { files: [{ file: "docs/b.md", additions: 4, deletions: 1 }] },
        },
        time: { created: clock(400), ran: clock(400), completed: clock(400) + SECOND },
      },
    ],
  })

  addMessage(db, "scratch", 1, "user", clock(296), {
    time: { created: clock(296) },
    text: "scratch ask",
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

describe("events: user and assistant rows carry their metadata without --text", () => {
  // covers: events.message-rows
  test("user rows print without any text, and carry no agent", async () => {
    const { source, env } = made()
    const { rows, stdout } = await run(["--database", source, "--type", "user"], env)
    const mine = rows.filter((row) => row.session === "root")
    expect(mine).toHaveLength(2)
    for (const row of mine) {
      expect(row).toMatchObject({ type: "user", agent: null })
      expect(row).not.toHaveProperty("text")
    }
    expect(stdout).not.toContain("Run the checks")
  })

  // covers: events.message-agent
  test("--agent leaves out user rows, which name no agent", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--agent", "build"], env)
    expect(ofType(rows, "user")).toHaveLength(0)
    expect(rows.every((row) => row.agent === "build")).toBe(true)
  })

  // covers: events.message-text
  test("--text adds the user text, and a final assistant reply has its text", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--text", "--type", "user,assistant"], env)
    const mine = ofType(rows, "user").find((row) => row.session === "root" && row.chars === 14)
    expect(mine?.text).toBe("Run the checks")
    expect(ofType(rows, "assistant").find((row) => row.session === "root")).toMatchObject({
      finish: "stop",
      text: "Typecheck first.",
    })
  })
})

describe("events: text lengths, clipping and the true length", () => {
  // covers: events.input-clip
  test("--text clips a tool input to 300 characters and keeps its true length", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--text", "--type", "tool"], env)
    const long = ofType(rows, "tool").find((row) => String(row.input).startsWith("echo zzz"))
    expect(String(long?.input)).toHaveLength(301)
    expect(long?.inputChars).toBe(405)
  })

  // covers: events.full-text-uncapped
  test("--full-text keeps a whole input and error, past 300 and 4000 characters", async () => {
    const { source, env } = made()
    const full = await run(["--database", source, "--full-text", "--type", "tool,user"], env)
    const input = ofType(full.rows, "tool").find((row) => String(row.input).startsWith("echo zzz"))
    expect(String(input?.input)).toHaveLength(405)
    const failed = ofType(full.rows, "tool").find((row) => row.error !== undefined)
    expect(String(failed?.error)).toHaveLength(400)
    const message = ofType(full.rows, "user").find((row) => row.chars === 5000)
    expect(String(message?.text)).toHaveLength(5000)
  })

  // covers: events.error-clip
  test("--text clips an error to 300 characters", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--text", "--type", "tool"], env)
    const failed = ofType(rows, "tool").find((row) => row.error !== undefined)
    expect(String(failed?.error)).toHaveLength(301)
  })

  // covers: events.text-chars
  test("a long user message reports its true length, clipped or not", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--text", "--type", "user"], env)
    const message = ofType(rows, "user").find((row) => row.chars === 5000)
    expect(String(message?.text)).toHaveLength(301)
  })
})

describe("events: edits, checks and their tree", () => {
  // covers: events.patch-edit
  test("a patch names its file and counts added plus deleted lines", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--type", "edit"], env)
    const patch = ofType(rows, "edit").find((row) => row.tool === "patch")
    expect(patch).toMatchObject({ kind: "code", changedLines: 3, status: "ok" })
    expect(patch).not.toHaveProperty("path")
    const withText = await run(["--database", source, "--text", "--type", "edit"], env)
    expect(ofType(withText.rows, "edit").find((row) => row.tool === "patch")?.path).toBe("src/a.ts")
  })

  // covers: events.tree-unchanged
  test("a check is unchanged only when no edit in the tree came since the last one", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--type", "tool"], env)
    const typechecks = ofType(rows, "tool")
      .filter((row) => row.session === "root" && row.group === "pnpm typecheck")
      .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    // In time order: the first check; one after the child's edit (not unchanged); a rerun with no
    // edit since (unchanged); and the same check run after a `cd` (a different key, so not unchanged).
    expect(typechecks.map((row) => row.unchangedTree)).toEqual([false, false, true, false])
    expect(typechecks.map((row) => row.repeat)).toEqual([false, true, true, false])
  })

  // covers: events.check-words
  test("a check word counts only as a checker or a runner's script", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--text", "--type", "tool"], env)
    const kind = (command: string) =>
      ofType(rows, "tool").find((row) => row.input === command)?.checkKind
    expect(kind("test -f src/a.ts")).toBeNull()
    expect(kind("grep test README.md")).toBeNull()
    expect(kind("CI=1 pnpm test")).toBe("test")
    expect(kind("cd api && pnpm typecheck")).toBe("typecheck")
  })

  // covers: events.compaction-duration
  test("a compaction with no recorded completion has no duration", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--type", "compaction"], env)
    expect(ofType(rows, "compaction")[0]?.durationMs).toBeNull()
  })
})

describe("events: edit metadata", () => {
  // covers: events.edit-metadata
  test("an edit counts the added and deleted lines of its metadata files, and names its path", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--text", "--type", "edit"], env)
    const edit = ofType(rows, "edit").find((row) => row.path === "docs/b.md")
    expect(edit).toMatchObject({ tool: "edit", kind: "doc", changedLines: 5 })
  })
})

describe("events: forks and named temp sessions", () => {
  // covers: events.fork-copies
  test("a fork's copied messages are not its own user or assistant rows", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--text", "--type", "user"], env)
    const forkRows = ofType(rows, "user").filter((row) => row.session === "fork")
    expect(forkRows.map((row) => row.text)).toEqual(["fork's own ask"])
    expect(forkRows.map((row) => row.session)).toEqual(["fork"])
  })

  // covers: events.named-temp
  test("--session names a temp-directory session and reads it", async () => {
    const { source, env } = made()
    const plain = await run(["--database", source, "--type", "user"], env)
    expect(plain.rows.some((row) => row.session === "scratch")).toBe(false)
    const named = await run(["--database", source, "--session", "scratch", "--type", "user"], env)
    expect(named.rows.some((row) => row.session === "scratch")).toBe(true)
    expect(named.header.excluded).toEqual({ temporaryDirectory: 0 })
  })
})

describe("events: rows are printed as they are built", () => {
  // covers: events.stream
  test("the header is the first chunk, and the chunks join to the collected output", async () => {
    const { source, env } = made()
    const chunks: Array<string> = []
    await executeEvents(["--database", source, "--text"], NOW, env, (chunk) => chunks.push(chunk))
    const collected = await run(["--database", source, "--text"], env)
    expect(chunks.length).toBeGreaterThan(1)
    expect(JSON.parse(chunks[0] ?? "")).toMatchObject({ type: "header" })
    expect(chunks.join("")).toBe(collected.stdout)
  })

  // covers: events.stream-refusal
  test("a refused request prints nothing, not even the header", async () => {
    const { source, env } = made()
    const chunks: Array<string> = []
    await expect(
      executeEvents(["--database", source, "--session", "nope"], NOW, env, (chunk) =>
        chunks.push(chunk),
      ),
    ).rejects.toThrow("No session")
    expect(chunks).toEqual([])
  })
})

describe("events: an unknown session is refused, as before", () => {
  test("--session with an unknown ID fails", async () => {
    const { source, env } = made()
    await expect(
      executeEvents(["--database", source, "--session", "nope"], NOW, env),
    ).rejects.toThrow('No session has the ID "nope"')
  })
})
