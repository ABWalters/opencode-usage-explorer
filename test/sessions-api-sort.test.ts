import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { executeSessions } from "../src/standalone/sessions-command.ts"
import { executeSession } from "../src/standalone/session-command.ts"
import type { createRateCatalog } from "../src/server/rate-catalog.ts"

/**
 * Two synthetic trees. `many` has more tokens on a model the catalogue does not list, so it has no
 * API figure. `few` has fewer tokens on the priced model. Recorded cost is zero for both.
 */
function fixture() {
  const temp = withTempDir("sessions-api-sort-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  db.exec(`
    CREATE TABLE credential (id TEXT PRIMARY KEY, integration_id TEXT, value TEXT NOT NULL);
  `)
  db.query("INSERT INTO credential VALUES ('sub', 'openai', ?)").run(
    '{"type":"oauth","methodID":"chatgpt-browser"}',
  )
  const tree = (id: string, model: string, input: number) => {
    addSession(db, id, { created: at(120), project: "/work/synthetic" })
    db.query(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, 'assistant', 1, ?, ?, ?)",
    ).run(
      `${id}-m1`,
      id,
      at(100),
      at(100),
      JSON.stringify({
        agent: "build",
        model: { providerID: "openai", id: model },
        credentialID: "sub",
        cost: 0,
        tokens: { input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      }),
    )
  }
  tree("many", "gpt-unlisted", 3_000_000)
  tree("few", "gpt-priced", 1_000_000)
  db.close()
  return { source, env, cleanup: temp.cleanup }
}

/** A synthetic catalogue: one model priced per million input tokens. Nothing is fetched. */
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

type SessionsJson = {
  sort: string
  sessions: Array<{ id: string; apiUsd: number | null }>
}

async function sessionOrder(args: Array<string>): Promise<Array<string>> {
  const f = fixture()
  cleanups.push(f.cleanup)
  const report = json<SessionsJson>(
    (
      await executeSessions([...args, "--all", "--json", "--database", f.source], NOW, f.env, {
        rateCatalog: catalog,
      })
    ).stdout,
  )
  return report.sessions.map((tree) => tree.id)
}

describe("sessions: a cost sort with --api-pricing ranks by the estimate", () => {
  test("the priced tree comes first even though the other has more tokens", async () => {
    expect(await sessionOrder(["--sort", "cost", "--api-pricing"])).toEqual(["few", "many"])
  })

  test("without --api-pricing the cost sort keeps the token order it falls back to", async () => {
    expect(await sessionOrder(["--sort", "cost"])).toEqual(["many", "few"])
  })

  test("--price-as prices the unlisted route, so its estimate now ranks it first", async () => {
    expect(
      await sessionOrder([
        "--sort",
        "cost",
        "--api-pricing",
        "--price-as",
        "openai/gpt-unlisted=openai/gpt-priced",
      ]),
    ).toEqual(["many", "few"])
  })

  test("--price-as is rejected without --api-pricing", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    await expect(
      executeSessions(
        ["--price-as", "openai/gpt-unlisted=openai/gpt-priced", "--all", "--database", f.source],
        NOW,
        f.env,
        { rateCatalog: catalog },
      ),
    ).rejects.toThrow("--price-as needs --api-pricing")
  })
})

describe("session --api-pricing prices the whole tree", () => {
  test("a priced tree has its estimate in JSON; a tree with no priced request is null", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const priced = json<{ apiPricing?: { usd: number | null } }>(
      (
        await executeSession(
          ["few", "--api-pricing", "--json", "--database", f.source],
          NOW,
          f.env,
          {
            rateCatalog: catalog,
          },
        )
      ).stdout,
    )
    expect(priced.apiPricing?.usd).toBeGreaterThan(0)
    const unpriced = json<{ apiPricing?: { usd: number | null } }>(
      (
        await executeSession(
          ["many", "--api-pricing", "--json", "--database", f.source],
          NOW,
          f.env,
          {
            rateCatalog: catalog,
          },
        )
      ).stdout,
    )
    expect(unpriced.apiPricing?.usd).toBeNull()
  })
})
