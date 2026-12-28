import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { join } from "node:path"
import { addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { executeUsage } from "../src/standalone/usage-command.ts"
import { executeSessions } from "../src/standalone/sessions-command.ts"
import { executeSession } from "../src/standalone/session-command.ts"
import { parsePriceAs } from "../src/standalone/usage-args.ts"
import { priceAsMap } from "../src/server/db/api-pricing-read.ts"
import type { createRateCatalog } from "../src/server/rate-catalog.ts"

/**
 * One request on the claude-agent route, which the estimate cannot price on its own: its credential
 * is never known. Priced as `gpt-priced` it costs what that model lists: 2 USD per million input.
 */
function fixture() {
  const temp = withTempDir("usage-price-as-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(120), project: "/work/gamma" })
  db.query(
    "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES ('m1', 'root', 'assistant', 1, ?, ?, ?)",
  ).run(
    at(100),
    at(100),
    JSON.stringify({
      agent: "build",
      model: { providerID: "claude-agent", id: "claude-x" },
      cost: 0,
      tokens: { input: 1_000_000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }),
  )
  db.close()
  return { source, env, cleanup: temp.cleanup }
}

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

/** A synthetic catalogue holding one priced model. Nothing is fetched. */
const catalog: Pick<ReturnType<typeof createRateCatalog>, "get"> = {
  get: async (selection: Array<string>) => ({
    selection,
    models: { "gpt-priced": { text: { input: { price: 2 }, output: { price: 5 } } } },
    stale: false,
    fetchedAt: NOW,
    available: true,
  }),
}

describe("usage --price-as: a route priced as another model's list rates", () => {
  // covers: usage.price-as
  test("without --price-as the route is unknown and has no estimate", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const report = json<{ apiPricing: { status: string; coverage: { unknownRoute: number } } }>(
      (
        await executeUsage(["--api-pricing", "--json", "--database", f.source], NOW, f.env, {
          rateCatalog: catalog,
        })
      ).stdout,
    )
    expect(report.apiPricing.status).toBe("unavailable")
    expect(report.apiPricing.coverage.unknownRoute).toBe(1)
  })

  // covers: usage.price-as-estimate
  test("with --price-as the route is estimated at the target's list rates and labelled", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const report = json<{
      apiPricing: {
        status: string
        estimateUsd: number
        coverage: { priced: number; unknownRoute: number }
        priceAs: Array<{ from: string; to: string }>
      }
    }>(
      (
        await executeUsage(
          [
            "--api-pricing",
            "--price-as",
            "claude-agent/claude-x=openai/gpt-priced",
            "--json",
            "--database",
            f.source,
          ],
          NOW,
          f.env,
          { rateCatalog: catalog },
        )
      ).stdout,
    )
    expect(report.apiPricing).toMatchObject({
      status: "available",
      estimateUsd: 2,
      coverage: { priced: 1, unknownRoute: 0 },
      priceAs: [{ from: "claude-agent/claude-x", to: "openai/gpt-priced" }],
    })
    const text = (
      await executeUsage(
        [
          "--api-pricing",
          "--price-as",
          "claude-agent/claude-x=openai/gpt-priced",
          "--database",
          f.source,
        ],
        NOW,
        f.env,
        { rateCatalog: catalog },
      )
    ).stdout
    expect(text).toContain("priced as list-price equivalents (--price-as), not invoices")
  })

  // covers: usage.price-as-flag
  test("--price-as needs --api-pricing, and a pair must be provider/model=provider/model", () => {
    expect(() => parsePriceAs("claude-agent/a=openai/b")).not.toThrow()
    // Any models.dev provider can be a target; its list rates are read from its own shard.
    expect(parsePriceAs("claude-agent/a=anthropic/claude-haiku-5-5")).toEqual([
      "claude-agent/a=anthropic/claude-haiku-5-5",
    ])
    expect(() => parsePriceAs("claude-agent/a=Anthropic/b")).toThrow("names a provider")
    expect(parsePriceAs("claude-agent/a=openai/b,openai/c=openai/d")).toHaveLength(2)
    expect(() => parsePriceAs("claude-agent=openai/b")).toThrow("--price-as takes")
    expect(() => parsePriceAs("a/b=c/d=e/f")).toThrow("--price-as takes")
    expect(() => parsePriceAs("a/b c=d/e")).toThrow("--price-as takes")
    expect(() => parsePriceAs(undefined)).not.toThrow()
  })

  test("the reader maps only well-formed pairs", () => {
    const map = priceAsMap(["claude-agent/a=openai/b", "no-equals", "=x/y"])
    expect(map.get("claude-agent/a")).toBe("openai/b")
    expect(map.has("no-equals")).toBe(false)
    expect(map.size).toBe(1)
  })

  // covers: usage.price-as-unmatched
  test("a --price-as source with no request in the period is an error, not a silent no-op", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    await expect(
      executeUsage(
        [
          "--api-pricing",
          "--price-as",
          "claude-agent/missing=openai/gpt-priced",
          "--database",
          f.source,
        ],
        NOW,
        f.env,
        { rateCatalog: catalog },
      ),
    ).rejects.toThrow("matches no request in the period")
  })

  test("--price-as without --api-pricing is refused before anything is read", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const db = new Database(f.source)
    db.close()
    await expect(
      executeUsage(["--price-as", "claude-agent/a=openai/b", "--database", f.source], NOW, f.env),
    ).rejects.toThrow("--price-as needs --api-pricing")
  })
})

describe("usage --price-as: a provider that models.dev does not list", () => {
  // covers: usage.cli-price-as
  test("a target whose provider is not listed exits as a usage error, naming the provider", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const notListed = {
      get: async (selection: Array<string>) => ({
        selection,
        models: {},
        stale: false,
        available: false,
        missing: true,
      }),
    }
    await expect(
      executeUsage(
        [
          "--api-pricing",
          "--price-as",
          "claude-agent/claude-x=nowhere/model-x",
          "--database",
          f.source,
        ],
        NOW,
        f.env,
        { rateCatalog: notListed },
      ),
    ).rejects.toThrow("models.dev does not list")
  })
})

describe("sessions and session --price-as: the same checks as usage", () => {
  const delisted = {
    get: async (selection: Array<string>) => ({
      selection,
      models: {},
      stale: false,
      available: false,
      missing: true,
    }),
  }

  // covers: usage.price-as-unmatched
  test("a --price-as source with no request in the period is refused by sessions and session", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const args = [
      "--api-pricing",
      "--price-as",
      "claude-agent/missing=openai/gpt-priced",
      "--database",
      f.source,
    ]
    await expect(executeSessions(args, NOW, f.env, { rateCatalog: catalog })).rejects.toThrow(
      "matches no request in the period",
    )
    await expect(
      executeSession(["root", ...args], NOW, f.env, { rateCatalog: catalog }),
    ).rejects.toThrow("matches no request in the period")
  })

  // covers: usage.cli-price-as
  test("a --price-as target that models.dev does not list is refused by sessions and session", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const args = [
      "--api-pricing",
      "--price-as",
      "claude-agent/claude-x=nowhere/model-x",
      "--database",
      f.source,
    ]
    await expect(executeSessions(args, NOW, f.env, { rateCatalog: delisted })).rejects.toThrow(
      "models.dev does not list",
    )
    await expect(
      executeSession(["root", ...args], NOW, f.env, { rateCatalog: delisted }),
    ).rejects.toThrow("models.dev does not list")
  })

  // covers: usage.cli-sessions
  test("a priced request is recorded, never estimated: recorded cost and the estimate are disjoint", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    // A second request in the same tree, with a recorded cost, on a route the estimate skips.
    const db = new Database(f.source)
    db.query(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES ('m2', 'root', 'assistant', 2, ?, ?, ?)",
    ).run(
      at(110),
      at(110),
      JSON.stringify({
        agent: "build",
        model: { providerID: "openai", id: "gpt-priced" },
        cost: 3,
        tokens: { input: 1_000_000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      }),
    )
    db.close()
    const report = json<{
      totals: { recordedUsd: number; apiUsd: number }
      sessions: Array<{ id: string; recordedUsd: number; apiUsd: number }>
    }>(
      (
        await executeSessions(
          [
            "--api-pricing",
            "--json",
            "--price-as",
            "claude-agent/claude-x=openai/gpt-priced",
            "--database",
            f.source,
          ],
          NOW,
          f.env,
          { rateCatalog: catalog },
        )
      ).stdout,
    )
    // The zero-cost claude-agent request is estimated (2 USD); the 3 USD recorded request is not.
    expect(report.sessions[0]).toMatchObject({ id: "root", recordedUsd: 3, apiUsd: 2 })
    expect(report.totals).toMatchObject({ recordedUsd: 3, apiUsd: 2 })
  })

  // covers: usage.cli-price-as
  test("without --price-as an unlisted provider leaves its routes unpriced, not an error", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const result = await executeUsage(
      ["--api-pricing", "--json", "--database", f.source],
      NOW,
      f.env,
      {
        rateCatalog: delisted,
      },
    )
    expect(result.exitCode).toBe(0)
  })
})
