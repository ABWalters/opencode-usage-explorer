import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import type { createRateCatalog } from "../src/server/rate-catalog.ts"
import { addMessage, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { MINUTE, SECOND } from "../src/shared/time.ts"
import { shell } from "./session-tree-kit.ts"
import { executeSession } from "../src/standalone/session-command.ts"

/**
 * A synthetic tree: `root` runs `build` on a priced OpenAI model and `plan` on an unlisted one.
 * Its calls wait (a sleep), mix waiting with work, or only work. Invented times and names only.
 */
function fixture() {
  const temp = withTempDir("session-waits-prices-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  db.exec(
    "CREATE TABLE credential (id TEXT PRIMARY KEY, integration_id TEXT, value TEXT NOT NULL);",
  )
  db.query("INSERT INTO credential VALUES ('sub', 'openai', ?)").run(
    '{"type":"oauth","methodID":"chatgpt-browser"}',
  )
  addSession(db, "root", { created: at(120), project: "/work/gamma" })
  const request = (
    seq: number,
    start: number,
    end: number,
    model: string,
    content: Array<unknown>,
    agent = "build",
  ) =>
    addMessage(db, "root", seq, "assistant", start, {
      time: { created: start, completed: end },
      agent,
      model: { providerID: "openai", id: model },
      credentialID: "sub",
      finish: "stop",
      cost: 0,
      tokens: { input: 1_000_000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      content,
    })
  // One request with a sleep that waits the whole 30s, inside the request's own time.
  request(1, at(110), at(100), "gpt-priced", [shell(at(108), 30 * SECOND, "sleep 30")])
  // One request that mixes a check with a sleep: the whole call is mixed, not waiting.
  request(2, at(90), at(80), "gpt-unlisted", [shell(at(88), 20 * SECOND, "pnpm test && sleep 20")])
  // A request with no agent rolls up under `unknown`; its row must price like any other.
  request(3, at(70), at(60), "gpt-priced", [], "")
  db.close()
  return { source, env, cleanup: temp.cleanup }
}

/** A catalogue with one priced model per million input tokens. Nothing is fetched. */
const catalog: Pick<ReturnType<typeof createRateCatalog>, "get"> = {
  get: async (selection: Array<string>) => ({
    selection,
    models: { "gpt-priced": { text: { input: { price: 2 }, output: { price: 5 } } } },
    stale: false,
    fetchedAt: NOW,
    available: true,
  }),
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

type WallJson = {
  busyMs: number
  waitingMs: number
  mixedWaitMs: number
  waitingUserMs: number
  idleMs: number
  wallMs: number
}

describe("session: waiting inside busy time", () => {
  // covers: usage.cli-session-waits
  test("a sleep call counts as waiting, a mixed call is only an upper bound, and waits stay in busy time", async () => {
    const { source, env } = made()
    const wall = json<{ wall: WallJson }>(
      (await executeSession(["root", "--json", "--database", source], NOW, env)).stdout,
    ).wall
    expect(wall.waitingMs).toBe(30 * SECOND)
    expect(wall.mixedWaitMs).toBe(20 * SECOND)
    expect(wall.waitingMs).toBeLessThanOrEqual(wall.busyMs)
    // Waiting is not added to the wall: the four parts still add up to it.
    expect(wall.busyMs + wall.waitingUserMs + wall.idleMs).toBe(wall.wallMs)
    expect(wall.busyMs).toBeGreaterThanOrEqual(wall.waitingMs + wall.mixedWaitMs)
  })

  // covers: usage.cli-session-waits
  test("the text report says what is waiting and what cannot be told apart", async () => {
    const { source, env } = made()
    const text = (await executeSession(["root", "--database", source], NOW, env)).stdout
    expect(text).toContain("Waiting inside busy time")
    expect(text).toContain("not told apart from work")
  })
})

describe("session: API-price estimate per agent and model row", () => {
  // covers: usage.cli-session-row-prices
  test("with --api-pricing, each row has its own estimate, and an unlisted model shows no USD", async () => {
    const { source, env } = made()
    const report = json<{
      agentModels: Array<{
        agent: string
        model: string
        apiPricing?: { usd: number | null; coverage: { priced: number; unpriced: number } }
      }>
      apiPricing?: { usd: number | null }
    }>(
      (
        await executeSession(["root", "--json", "--api-pricing", "--database", source], NOW, env, {
          rateCatalog: catalog,
        })
      ).stdout,
    )
    const noAgent = report.agentModels.find(
      (row) => row.agent === "unknown" && row.model === "openai/gpt-priced",
    )
    expect(noAgent?.apiPricing?.usd).toBeGreaterThan(0)
    const priced = report.agentModels.find(
      (row) => row.agent === "build" && row.model === "openai/gpt-priced",
    )
    const unlisted = report.agentModels.find((row) => row.model === "openai/gpt-unlisted")
    expect(priced?.apiPricing?.usd).toBeGreaterThan(0)
    expect(priced?.apiPricing?.coverage.unpriced).toBe(0)
    expect(unlisted?.apiPricing?.usd).toBeNull()
    expect(unlisted?.apiPricing?.coverage.unpriced).toBeGreaterThan(0)
    // The rows add up to the tree figure: each request is in exactly one row.
    const rowTotal = report.agentModels.reduce((sum, row) => sum + (row.apiPricing?.usd ?? 0), 0)
    expect(rowTotal).toBeCloseTo(report.apiPricing?.usd ?? 0, 9)
  })

  // covers: usage.cli-session-row-prices
  test("without --api-pricing, rows carry no estimate", async () => {
    const { source, env } = made()
    const report = json<{ agentModels: Array<{ apiPricing?: unknown }> }>(
      (await executeSession(["root", "--json", "--database", source], NOW, env)).stdout,
    )
    expect(report.agentModels.every((row) => row.apiPricing === undefined)).toBe(true)
  })

  // covers: usage.cli-session-row-prices
  test("the text table adds an API-price column, with partial marking on unpriced rows", async () => {
    const { source, env } = made()
    const text = (
      await executeSession(["root", "--api-pricing", "--database", source], NOW, env, {
        rateCatalog: catalog,
      })
    ).stdout
    expect(text).toContain("API-price estimate")
    expect(text).toContain("(partial)")
  })
})

/**
 * A parent sleeps for ten minutes while its child works over the same stretch, then sleeps alone for
 * a minute. Only the lone minute is waiting: the rest of the sleep overlaps the child's work.
 */
function parentAndChild() {
  const temp = withTempDir("session-waits-parent-child-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(70), project: "/work/gamma" })
  addSession(db, "child", { parent: "root", created: at(50), project: "/work/gamma" })
  const assistant = (
    session: string,
    seq: number,
    start: number,
    end: number,
    content: Array<unknown>,
  ) =>
    addMessage(db, session, seq, "assistant", start, {
      time: { created: start, completed: end },
      agent: session === "root" ? "build" : "explore",
      model: { providerID: "openai", id: "gpt-priced" },
      finish: "stop",
      cost: 0,
      tokens: { input: 1000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      content,
    })
  assistant("root", 1, at(60), at(1), [
    shell(at(50), 10 * MINUTE, "sleep 600"),
    shell(at(20), MINUTE, "sleep 60"),
  ])
  assistant("child", 1, at(50), at(40), [])
  db.close()
  return { source, env, cleanup: temp.cleanup }
}

describe("session: waiting beside another session's work", () => {
  // covers: usage.cli-session-waits
  test("a parent's sleep that overlaps its child's work is not waiting; a lone sleep is", async () => {
    const { source, env, cleanup } = parentAndChild()
    cleanups.push(cleanup)
    const wall = json<{ wall: WallJson }>(
      (await executeSession(["root", "--json", "--database", source], NOW, env)).stdout,
    ).wall
    expect(wall.waitingMs).toBe(MINUTE)
    expect(wall.mixedWaitMs).toBe(0)
    expect(wall.busyMs + wall.waitingUserMs + wall.idleMs).toBe(wall.wallMs)
  })
})
