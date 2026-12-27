import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { executeUsage } from "../src/standalone/usage-command.ts"
import { executeSessions } from "../src/standalone/sessions-command.ts"
import type { createRateCatalog } from "../src/server/rate-catalog.ts"

/**
 * Synthetic store with one OpenAI request on a subscription credential. `gpt-priced` is in the
 * injected catalogue; `gpt-unlisted` is not, so its request cannot be priced.
 */
function fixture(options: { unlisted: boolean }) {
  const temp = withTempDir("usage-estimates-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  db.exec(`
    CREATE TABLE credential (id TEXT PRIMARY KEY, integration_id TEXT, value TEXT NOT NULL);
  `)
  db.query("INSERT INTO credential VALUES ('sub', 'openai', ?)").run(
    '{"type":"oauth","methodID":"chatgpt-browser"}',
  )
  addSession(db, "root", { created: at(120), project: "/work/gamma" })
  const message = (id: string, seq: number, model: string, input: number) =>
    db
      .query(
        "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, 'root', 'assistant', ?, ?, ?, ?)",
      )
      .run(
        id,
        seq,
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
  message("m1", 1, "gpt-priced", 1_000_000)
  if (options.unlisted) {
    message("m2", 2, "gpt-unlisted", 1_000_000)
  }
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

function made(options: { unlisted: boolean }) {
  const f = fixture(options)
  cleanups.push(f.cleanup)
  return f
}

type GroupJson = {
  key: string
  apiUsd?: number | null
  apiCoverage?: { priced: number; unpriced: number; unknownRoute: number }
}

describe("usage: priced API-price estimates through an injected catalogue", () => {
  test("a priced group has its estimate and coverage; the total says available", async () => {
    const { source, env } = made({ unlisted: false })
    const report = json<{ groups: Array<GroupJson>; apiPricing: { status: string } }>(
      (
        await executeUsage(
          ["--by", "model", "--all", "--api-pricing", "--json", "--database", source],
          NOW,
          env,
          { rateCatalog: catalog },
        )
      ).stdout,
    )
    const priced = report.groups.find((group) => group.apiCoverage?.priced === 1)
    expect(priced?.apiUsd).toBeGreaterThan(0)
    expect(priced?.apiCoverage).toEqual({ priced: 1, unpriced: 0, unknownRoute: 0 })
    expect(report.apiPricing.status).toBe("available")
  })

  test("a group with a request that cannot be priced is marked partial in text", async () => {
    const { source, env } = made({ unlisted: true })
    const text = (
      await executeUsage(
        ["--by", "model", "--all", "--api-pricing", "--database", source],
        NOW,
        env,
        {
          rateCatalog: catalog,
        },
      )
    ).stdout
    expect(text).toContain("(partial)")
    const report = json<{ apiPricing: { coverage: { unpriced: number } } }>(
      (
        await executeUsage(
          ["--by", "model", "--all", "--api-pricing", "--json", "--database", source],
          NOW,
          env,
          { rateCatalog: catalog },
        )
      ).stdout,
    )
    expect(report.apiPricing.coverage.unpriced).toBe(1)
  })

  test("sessions --api-pricing prices each tree through the same path", async () => {
    const { source, env } = made({ unlisted: false })
    const report = json<{ sessions: Array<{ id: string; apiUsd: number | null }> }>(
      (
        await executeSessions(
          ["--all", "--api-pricing", "--json", "--database", source],
          NOW,
          env,
          { rateCatalog: catalog },
        )
      ).stdout,
    )
    expect(report.sessions.find((tree) => tree.id === "root")?.apiUsd).toBeGreaterThan(0)
  })

  test("project --vs has no per-group estimate column; the total still has one", async () => {
    const { source, env } = made({ unlisted: false })
    const report = json<{
      compare: {
        sections: Array<{ id: string; rows: Array<{ metrics: Record<string, unknown> }> }>
      }
    }>(
      (
        await executeUsage(
          [
            "--by",
            "project",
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
          { rateCatalog: catalog },
        )
      ).stdout,
    )
    const groups = report.compare.sections.find((section) => section.id === "groups")
    expect(groups?.rows.every((row) => !("apiUsd" in row.metrics))).toBe(true)
    const totals = report.compare.sections.find((section) => section.id === "totals")
    expect(totals?.rows[0]?.metrics).toHaveProperty("apiUsd")
  })
})
