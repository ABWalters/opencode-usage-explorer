import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addMessage, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { assistant, shell, subagentCall, toolCall } from "./session-tree-kit.ts"
import { executeEvents } from "../src/standalone/events-command.ts"

/** One line of output after the header: an event row or a turn row. */
type Row = Record<string, unknown> & { type: string }

const HOUR = 60 * 60 * 1000
/** The fixture's clock starts two hours before NOW, and every time is an offset from it in ms. */
const BASE = NOW - 2 * HOUR
const T = (ms: number) => BASE + ms

/**
 * A synthetic tree written the way OpenCode writes it. Every value is invented.
 *
 * - Turn `root-m1`: a request that runs a test (`pnpm test`), a request that edits a file, and a
 *   request that starts a child (`child`), whose request runs a lint. The child's model differs.
 * - Turn `root-m5`: one text-only request, with no effort recorded.
 * - Turn `root-m7`: a request that asks the user a question, which waits 5 s.
 * - Turn `root-m9`: a request with two overlapping shell calls, one of them a check.
 * - Session `fork`: its first message is a copy of its parent's, dated before the fork began.
 */
function fixture() {
  const temp = withTempDir("events-turns-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: T(0), project: "/work/zeta" })
  addSession(db, "child", { parent: "root", created: T(16_000), project: "/work/zeta" })
  addSession(db, "fork", { fork: "root", created: T(90_000), project: "/work/zeta" })

  addMessage(db, "root", 1, "user", T(0), { time: { created: T(0) }, text: "First ask" })
  assistant(db, "root", 2, {
    start: T(1000),
    completed: T(10_000),
    firstToken: T(1500),
    variant: "high",
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [shell(T(4000), 3000, "pnpm test")],
  })
  assistant(db, "root", 3, {
    start: T(11_000),
    completed: T(15_000),
    firstToken: T(11_500),
    variant: "high",
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [
      toolCall("edit", { filePath: "src/a.ts", oldString: "a", newString: "b" }, T(12_000), 500),
    ],
  })
  assistant(db, "root", 4, {
    start: T(16_000),
    completed: T(30_000),
    variant: "high",
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [subagentCall(T(16_000), 10_000)],
  })
  assistant(db, "child", 1, {
    start: T(17_000),
    completed: T(25_000),
    provider: "openai",
    model: "gpt",
    variant: "low",
    input: 50,
    output: 5,
    cost: 0.05,
    content: [shell(T(20_000), 2000, "pnpm lint")],
  })

  addMessage(db, "root", 5, "user", T(40_000), { time: { created: T(40_000) }, text: "Second ask" })
  assistant(db, "root", 6, {
    start: T(41_000),
    completed: T(43_000),
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [{ type: "text", text: "Done." }],
  })

  addMessage(db, "root", 7, "user", T(60_000), { time: { created: T(60_000) }, text: "Third ask" })
  assistant(db, "root", 8, {
    start: T(61_000),
    completed: T(64_000),
    variant: "high",
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [toolCall("question", { questions: [] }, T(62_000), 5000)],
  })

  addMessage(db, "root", 9, "user", T(70_000), { time: { created: T(70_000) }, text: "Fourth ask" })
  assistant(db, "root", 10, {
    start: T(71_000),
    completed: T(76_000),
    variant: "max",
    model: "beta",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [shell(T(72_000), 3000, "pnpm lint"), shell(T(72_500), 3000, "git status")],
  })

  // The fork's first message is a copy of the parent's, dated before the fork began.
  addMessage(db, "fork", 1, "user", T(60_000), { time: { created: T(60_000) }, text: "copied ask" })
  addMessage(db, "fork", 2, "user", T(91_000), { time: { created: T(91_000) }, text: "fork ask" })
  assistant(db, "fork", 3, {
    start: T(92_000),
    completed: T(93_000),
    variant: "high",
    model: "alpha",
    input: 10,
    output: 5,
    cost: 0.01,
    content: [{ type: "text", text: "Fork reply" }],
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
  return { header: header ?? { type: "missing" }, rows }
}

const turns = (rows: Array<Row>) => rows.filter((row) => row.type === "turn")
const turnOf = (rows: Array<Row>, requestId: string) =>
  turns(rows).find((row) => row.requestId === requestId)

describe("events: request rows carry their effort and their timing", () => {
  // covers: events.request-timing
  test("a request names its effort, its duration and first token, and splits its tool time out", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--type", "request"], env)
    const request = (id: string) => rows.find((row) => row.requestId === id)
    // A test ran inside the request: 3 s of its 9 s, and the first token came 0.5 s in.
    expect(request("root-m2")).toMatchObject({
      variant: "high",
      durationMs: 9000,
      firstTokenMs: 500,
      toolMs: 3000,
      modelMs: 6000,
    })
    // No first token was recorded, so it is null; the child's call covers the request's 10 s.
    expect(request("root-m4")).toMatchObject({ firstTokenMs: null, toolMs: 10_000, modelMs: 4000 })
    // No effort was recorded, so it is null.
    expect(request("root-m6")).toMatchObject({ variant: null, durationMs: 2000 })
    // Two overlapping calls in one request count once.
    expect(request("root-m10")).toMatchObject({ toolMs: 3500, modelMs: 1500 })
  })
})

describe("events --turns: one row per user message, with its time split", () => {
  // covers: events.turns
  test("a turn counts its child session's requests, checks and edits, and names its primary model", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--turns"], env)
    expect(turnOf(rows, "root-m1")).toMatchObject({
      type: "turn",
      session: "root",
      root: "root",
      parent: null,
      depth: 0,
      agent: null,
      at: new Date(T(1000)).toISOString(),
      model: "anthropic/alpha",
      variant: "high",
      models: [
        { model: "anthropic/alpha", variant: "high", requests: 3 },
        { model: "openai/gpt", variant: "low", requests: 1 },
      ],
      // Three root requests and the child's one.
      requests: 4,
      childSessions: 1,
      checks: 2,
      edits: 1,
      filesChanged: true,
    })
  })

  // covers: events.turn-time
  test("a turn's wall time splits into model, check, other tool, waiting and idle time", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--turns"], env)
    // Busy time is 27 s; the test and the lint are 5 s of it, the edit 0.5 s, the rest is model.
    // The 2 s between the first and second request is idle.
    expect(turnOf(rows, "root-m1")).toMatchObject({
      wallMs: 29_000,
      modelMs: 21_500,
      checkMs: 5000,
      otherToolMs: 500,
      waitingUserMs: 0,
      idleMs: 2000,
    })
    expect(turnOf(rows, "root-m5")).toMatchObject({
      model: "anthropic/alpha",
      variant: null,
      requests: 1,
      childSessions: 0,
      checks: 0,
      filesChanged: false,
      wallMs: 2000,
      modelMs: 2000,
    })
    for (const turn of turns(rows)) {
      const parts = Number(turn.modelMs) + Number(turn.checkMs) + Number(turn.otherToolMs)
      const rest = Number(turn.waitingUserMs) + Number(turn.idleMs)
      expect(parts + rest).toBe(Number(turn.wallMs))
    }
  })

  // covers: events.turn-waits
  test("time a user question holds the turn counts as waiting, not as model time", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--turns"], env)
    // The request ran one second before the question, which then waited 5 s more.
    expect(turnOf(rows, "root-m7")).toMatchObject({
      wallMs: 6000,
      modelMs: 1000,
      waitingUserMs: 5000,
      idleMs: 0,
    })
  })

  // covers: events.turn-parallel
  test("two overlapping calls in one turn count once: the check keeps its own time", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--turns"], env)
    // The lint ran 3 s and `git status` 3 s, overlapping by 2.5 s: 3.5 s of tool time, not 6 s.
    expect(turnOf(rows, "root-m9")).toMatchObject({
      wallMs: 5000,
      modelMs: 1500,
      checkMs: 3000,
      otherToolMs: 500,
      checks: 1,
    })
  })

  // covers: events.turn-forks
  test("a fork's copied message starts no turn; its own message does", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--turns"], env)
    const forkTurns = turns(rows).filter((row) => row.session === "fork")
    expect(forkTurns.map((row) => row.requestId)).toEqual(["fork-m2"])
    expect(turns(rows).some((row) => row.requestId === "fork-m1")).toBe(false)
    expect(forkTurns[0]).toMatchObject({ model: "anthropic/alpha", variant: "high", requests: 1 })
  })
})

describe("events --turns: filters and arguments", () => {
  // covers: events.turn-filters
  test("--changed, --model and --variant keep the turns of that primary model and effort", async () => {
    const { source, env } = made()
    const ids = async (args: Array<string>) =>
      turns((await run(["--database", source, "--turns", ...args], env)).rows).map(
        (row) => row.requestId,
      )
    expect(await ids(["--changed"])).toEqual(["root-m1"])
    expect(await ids(["--model", "anthropic/alpha", "--variant", "high"])).toEqual([
      "root-m1",
      "root-m7",
      "fork-m2",
    ])
    expect(await ids(["--model", "anthropic/beta"])).toEqual(["root-m9"])
    const { header } = await run(["--database", source, "--turns", "--variant", "max"], env)
    expect(header).toMatchObject({
      mode: "turns",
      filter: { model: null, variant: "max", changed: null, types: null },
    })
  })

  // covers: events.turn-args
  test("turn flags that would do nothing, or mix with event flags, are refused", async () => {
    const { source, env } = made()
    await expect(
      executeEvents(["--database", source, "--turns", "--type", "tool"], NOW, env),
    ).rejects.toThrow("--turns gives one row per user message")
    await expect(
      executeEvents(["--database", source, "--model", "anthropic/alpha"], NOW, env),
    ).rejects.toThrow("--model filters turns: add --turns")
  })
})
