import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addMessage, addNotice, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { assistant, shell, toolCall } from "./session-tree-kit.ts"
import { executeEvents } from "../src/standalone/events-command.ts"

/** One line of output after the header: an event row or a turn row. */
type Row = Record<string, unknown> & { type: string }

const HOUR = 60 * 60 * 1000
/** The main fixture's clock starts two hours before NOW; each time is an offset from it in ms. */
const BASE = NOW - 2 * HOUR
const T = (ms: number) => BASE + ms
/** The rules fixture starts six hours before NOW, so a three-hour request still ends before NOW. */
const R = (ms: number) => NOW - 6 * HOUR + ms
/** An absolute time from an ISO 8601 string, for fixtures that sit on a day boundary. */
const at = (iso: string) => Date.parse(iso)

/** A subagent call that started `child` (its own session) and ran for `ms`. */
const spawn = (child: string, created: number, ms: number) => ({
  type: "tool",
  name: "subagent",
  state: {
    status: "completed",
    input: { agent: "explore", description: "Find the test setup" },
    metadata: { sessionID: child },
  },
  time: { created, ran: created, completed: created + ms },
})

/**
 * A synthetic tree written the way OpenCode writes it. Every value is invented.
 *
 * - Turn `root-m1`: a request that runs a test, a request that edits a file, and a request that
 *   starts `child`, whose request runs a lint. The child's model differs.
 * - Turn `root-m5`: one text-only request, with no effort recorded, and a write to a scratch folder.
 * - Turn `root-m7`: a request that asks the user a question, which waits 5 s.
 * - Turn `root-m9`: a request with two overlapping shell calls, one of them a check.
 * - Turn `root-m11`: a request that starts two children in parallel; one tests while the other
 *   is still generating.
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
    content: [spawn("child", T(16_000), 10_000)],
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
    content: [
      // A write to a scratch folder takes no time and is not a change to keep.
      toolCall("write", { filePath: "scratch/notes.md", content: "x" }, T(41_500), 0),
      { type: "text", text: "Done." },
    ],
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

  // Two children run in parallel. `fan-x` tests while `fan-y` is still generating.
  addMessage(db, "root", 11, "user", T(99_000), { time: { created: T(99_000) }, text: "Fan out" })
  assistant(db, "root", 12, {
    start: T(100_000),
    completed: T(110_000),
    variant: "low",
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [spawn("fan-x", T(100_000), 10_000), spawn("fan-y", T(100_000), 10_000)],
  })
  addSession(db, "fan-x", { parent: "root", created: T(101_000), project: "/work/zeta" })
  addSession(db, "fan-y", { parent: "root", created: T(101_000), project: "/work/zeta" })
  assistant(db, "fan-x", 1, {
    start: T(101_000),
    completed: T(109_000),
    model: "alpha",
    input: 50,
    output: 5,
    cost: 0.05,
    content: [shell(T(102_000), 6000, "pnpm test")],
  })
  assistant(db, "fan-y", 1, {
    start: T(103_000),
    completed: T(107_000),
    model: "alpha",
    input: 50,
    output: 5,
    cost: 0.05,
    content: [],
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

/**
 * The turn-start rules, in one session. A user message whose reply failed (no tokens) keeps its
 * row. A user message sent mid-run starts a turn. A subagent notice after the session went idle
 * joins the turn it is in. An automation notice after idle starts its own turn with no user
 * message, and an unlabelled notice joins that turn. A request that failed after more than two
 * hours is stale and counts for nothing.
 */
function rulesFixture() {
  const temp = withTempDir("events-turns-rules-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "rules", { created: R(0), project: "/work/eta" })
  addMessage(db, "rules", 1, "user", R(0), { time: { created: R(0) }, text: "First ask" })
  // No tokens: the reply failed, so it is not a request.
  addMessage(db, "rules", 2, "assistant", R(1000), {
    time: { created: R(1000), completed: R(2000) },
    model: { providerID: "anthropic", id: "alpha" },
    agent: "build",
    finish: "error",
    cost: 0,
    content: [],
  })
  addMessage(db, "rules", 3, "user", R(2500), { time: { created: R(2500) }, text: "Steer" })
  assistant(db, "rules", 4, {
    start: R(3000),
    completed: R(4000),
    variant: "high",
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [],
  })
  addMessage(db, "rules", 5, "idle", R(5000), { time: { created: R(5000) }, outcome: "done" })
  addNotice(db, "rules", 6, "synthetic", R(6000), { source: "subagent" })
  addNotice(db, "rules", 7, "synthetic", R(7000), { source: "cron" })
  assistant(db, "rules", 8, {
    start: R(7500),
    completed: R(8000),
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [],
  })
  addNotice(db, "rules", 9, "synthetic", R(9000))
  // Ends after three hours and failed: stale, so it counts for nothing.
  assistant(db, "rules", 10, {
    start: R(10_000),
    completed: R(10_000) + 3 * HOUR,
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    finish: "error",
    content: [],
  })
  db.close()
  return { source, env, cleanup: temp.cleanup }
}

/**
 * One child started by two turns: the subagent call in each turn names the same child session, as a
 * resume does. The child's first request belongs to the first turn, its second to the second.
 */
function resumeFixture() {
  const temp = withTempDir("events-turns-resume-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "boss", { created: T(0), project: "/work/theta" })
  addSession(db, "helper", { parent: "boss", created: T(1000), project: "/work/theta" })
  addMessage(db, "boss", 1, "user", T(0), { time: { created: T(0) }, text: "Ask one" })
  assistant(db, "boss", 2, {
    start: T(500),
    completed: T(3000),
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [spawn("helper", T(500), 2000)],
  })
  assistant(db, "helper", 1, {
    start: T(1000),
    completed: T(2500),
    model: "alpha",
    input: 50,
    output: 5,
    cost: 0.05,
    content: [],
  })
  addMessage(db, "boss", 3, "user", T(10_000), { time: { created: T(10_000) }, text: "Ask two" })
  assistant(db, "boss", 4, {
    start: T(10_500),
    completed: T(13_000),
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [spawn("helper", T(10_500), 2000)],
  })
  assistant(db, "helper", 2, {
    start: T(11_000),
    completed: T(12_500),
    model: "alpha",
    input: 50,
    output: 5,
    cost: 0.05,
    content: [],
  })
  db.close()
  return { source, env, cleanup: temp.cleanup }
}

/**
 * Turns at the edge of a day, in UTC. A turn whose prompt falls before the period is not listed,
 * though its reply runs into the period. A turn whose prompt falls inside it counts its whole work,
 * even the part after the period's end. A prompt just before the end whose reply lands after it
 * still finds its session.
 */
function boundaryFixture() {
  const temp = withTempDir("events-turns-edge-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "edge", { created: at("2026-12-19T23:59:00Z"), project: "/work/iota" })
  addMessage(db, "edge", 1, "user", at("2026-12-19T23:59:50Z"), {
    time: { created: at("2026-12-19T23:59:50Z") },
    text: "Before the period",
  })
  assistant(db, "edge", 2, {
    start: at("2026-12-19T23:59:55Z"),
    completed: at("2026-12-20T00:00:20Z"),
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [],
  })
  addMessage(db, "edge", 3, "user", at("2026-12-20T23:59:30Z"), {
    time: { created: at("2026-12-20T23:59:30Z") },
    text: "Inside the period",
  })
  assistant(db, "edge", 4, {
    start: at("2026-12-20T23:59:40Z"),
    completed: at("2026-12-21T00:00:10Z"),
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [],
  })
  addSession(db, "late", { created: at("2026-12-20T23:59:00Z"), project: "/work/iota" })
  addMessage(db, "late", 1, "user", at("2026-12-20T23:59:59Z"), {
    time: { created: at("2026-12-20T23:59:59Z") },
    text: "Just before the end",
  })
  assistant(db, "late", 2, {
    start: at("2026-12-21T00:00:05Z"),
    completed: at("2026-12-21T00:00:20Z"),
    model: "alpha",
    input: 100,
    output: 10,
    cost: 0.1,
    content: [],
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
    // Busy time is 27 s. The test and the lint are 5 s of it. The edit (0.5 s) and the 2 s the
    // parent waits on its child before the child's first request and after its last are other
    // tool time; the rest, 19.5 s, is generation. The 2 s between the first and second request is idle.
    expect(turnOf(rows, "root-m1")).toMatchObject({
      wallMs: 29_000,
      modelMs: 19_500,
      checkMs: 5000,
      otherToolMs: 2500,
      waitingUserMs: 0,
      idleMs: 2000,
    })
    expect(turnOf(rows, "root-m5")).toMatchObject({
      model: "anthropic/alpha",
      variant: null,
      requests: 1,
      childSessions: 0,
      checks: 0,
      edits: 0,
      // The only write went to a scratch folder, so the turn changed no file.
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

  // covers: events.turn-parallel-models
  test("a child's test does not take time from a parallel child that is generating", async () => {
    const { source, env } = made()
    const { rows } = await run(["--database", source, "--turns"], env)
    // `fan-y` generates for 4 s while `fan-x` tests for 6 s. Its generation stays model time, so
    // model time is 1 s + 4 s + 1 s. The test's 2 s with nobody generating are check time, and
    // the 2 s the parent waits outside both children are other tool time.
    expect(turnOf(rows, "root-m11")).toMatchObject({
      wallMs: 10_000,
      modelMs: 6000,
      checkMs: 2000,
      otherToolMs: 2000,
      idleMs: 0,
      requests: 3,
      childSessions: 2,
      checks: 1,
      // The primary pair is the root session's own; every pair the turn used is in `models`.
      model: "anthropic/alpha",
      variant: "low",
      models: [
        { model: "anthropic/alpha", variant: null, requests: 2 },
        { model: "anthropic/alpha", variant: "low", requests: 1 },
      ],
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

describe("events --turns: a resumed child belongs to each turn that resumed it", () => {
  // covers: events.turns
  test("each child request goes to the latest spawn call at or before it", async () => {
    const temp = resumeFixture()
    cleanups.push(temp.cleanup)
    const { rows } = await run(["--database", temp.source, "--turns"], temp.env)
    // Turn one: its own request and the child's first one. Turn two: its request and the second.
    expect(turnOf(rows, "boss-m1")).toMatchObject({ requests: 2, childSessions: 1 })
    expect(turnOf(rows, "boss-m3")).toMatchObject({ requests: 2, childSessions: 1 })
  })
})

describe("events --turns: where a turn starts and what it counts", () => {
  // covers: events.turn-starts
  test("a failed reply keeps its user row, a mid-run message starts a turn, and notices split", async () => {
    const temp = rulesFixture()
    cleanups.push(temp.cleanup)
    const { rows } = await run(["--database", temp.source, "--turns"], temp.env)
    const mine = turns(rows).filter((row) => row.session === "rules")
    // The failed reply has no tokens, so it is no request. Its one second of run still counts as
    // time, and its user row is listed with that time and no model.
    expect(mine.map((row) => row.requestId)).toEqual(["rules-m1", "rules-m3", null])
    expect(mine[0]).toMatchObject({
      requests: 0,
      wallMs: 1000,
      modelMs: 1000,
      model: null,
      models: [],
    })
    // The subagent notice after idle joins the steer turn, so it starts nothing and adds no time.
    expect(mine[1]).toMatchObject({ requests: 1, variant: "high", wallMs: 1000, modelMs: 1000 })
    // The automation notice after idle starts its own turn. The unlabelled one after it joins.
    // The stale failed request, ended after three hours, counts for nothing.
    expect(mine[2]).toMatchObject({ requestId: null, requests: 1, wallMs: 500, modelMs: 500 })
  })
})

describe("events --turns: a turn is listed by its prompt and counts its whole work", () => {
  // covers: events.turn-period
  test("the period lists turns by their prompt, and their work runs past the period's end", async () => {
    const temp = boundaryFixture()
    cleanups.push(temp.cleanup)
    const { rows } = await run(
      [
        "--database",
        temp.source,
        "--turns",
        "--from",
        "2026-12-20",
        "--to",
        "2026-12-20",
        "--tz",
        "UTC",
      ],
      temp.env,
    )
    const listed = turns(rows).map((row) => row.requestId)
    // The first turn's prompt is before the period, so it is not listed, even though its reply runs in.
    expect(listed).not.toContain("edge-m1")
    // The prompt is inside, and its 30 s of reply count whole, past midnight.
    expect(turnOf(rows, "edge-m3")).toMatchObject({ wallMs: 30_000, modelMs: 30_000, requests: 1 })
    // A prompt at 23:59:59 finds its session even though its reply starts after the period.
    expect(turnOf(rows, "late-m1")).toMatchObject({ wallMs: 15_000, modelMs: 15_000, requests: 1 })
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
    // A bare model name is not a provider/model pair, so it is refused rather than matching nothing.
    await expect(
      executeEvents(["--database", source, "--turns", "--model", "alpha"], NOW, env),
    ).rejects.toThrow("--model needs provider/model")
  })

  // covers: events.turn-filters-empty
  test("a filter that matches no turn says so on stderr, and prints no turn", async () => {
    const { source, env } = made()
    const notes: Array<string> = []
    const { stdout } = await executeEvents(
      ["--database", source, "--turns", "--model", "nobody/none"],
      NOW,
      env,
      undefined,
      (text) => notes.push(text),
    )
    expect(stdout.trimEnd().split("\n")).toHaveLength(1)
    expect(notes.join("")).toContain("No turn matched")
  })
})
