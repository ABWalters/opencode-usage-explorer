import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addMessage, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { executeUsage } from "../src/standalone/usage-command.ts"
import type { createRateCatalog } from "../src/server/rate-catalog.ts"

/**
 * Two sessions on the same mapped route, each with one million input tokens: `work` runs in a
 * project directory, `scratch` in /tmp. Priced as `gpt-priced` (2 USD per million input), each
 * session's request is 2 USD, so the estimate depends only on which sessions it covers.
 */
function fixture() {
  const temp = withTempDir("temp-estimates-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "work", { created: at(120), project: "/work/alpha" })
  addSession(db, "scratch", { created: at(121), project: "/tmp/eval" })
  db.run("UPDATE session_v2 SET directory = '/tmp/eval' WHERE id = 'scratch'")
  for (const session of ["work", "scratch"]) {
    addMessage(db, session, 1, "assistant", at(100), {
      time: { created: at(100), completed: at(99) },
      agent: "build",
      model: { providerID: "claude-agent", id: "claude-x" },
      cost: 0,
      tokens: { input: 1_000_000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    })
  }
  db.close()
  return { source, env, cleanup: temp.cleanup }
}

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

const catalog: Pick<ReturnType<typeof createRateCatalog>, "get"> = {
  get: async (selection: Array<string>) => ({
    selection,
    models: { "gpt-priced": { text: { input: { price: 2 }, output: { price: 5 } } } },
    stale: false,
    fetchedAt: NOW,
    available: true,
  }),
}

type Report = {
  apiPricing: { estimateUsd: number; coverage: { priced: number } }
  totals: { recordedUsd: number; tokens: number }
  excluded: { temporaryDirectory: number }
}

describe("usage --api-pricing: the estimate covers the same sessions as the totals", () => {
  // covers: usage.estimate-temp
  test("without --include-temp the estimate leaves out the temp session, as the totals do", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const args = [
      "--api-pricing",
      "--price-as",
      "claude-agent/claude-x=anthropic/gpt-priced",
      "--json",
      "--database",
      f.source,
    ]
    const report = json<Report>(
      (await executeUsage(args, NOW, f.env, { rateCatalog: catalog })).stdout,
    )
    expect(report.totals.tokens).toBe(1_000_000)
    expect(report.excluded).toEqual({ temporaryDirectory: 1 })
    expect(report.apiPricing).toMatchObject({ estimateUsd: 2, coverage: { priced: 1 } })
  })

  // covers: usage.estimate-temp-included
  test("--include-temp counts both sessions in the estimate", async () => {
    const f = fixture()
    cleanups.push(f.cleanup)
    const args = [
      "--api-pricing",
      "--price-as",
      "claude-agent/claude-x=anthropic/gpt-priced",
      "--include-temp",
      "--json",
      "--database",
      f.source,
    ]
    const report = json<Report>(
      (await executeUsage(args, NOW, f.env, { rateCatalog: catalog })).stdout,
    )
    expect(report.totals.tokens).toBe(2_000_000)
    expect(report.apiPricing).toMatchObject({ estimateUsd: 4, coverage: { priced: 2 } })
  })
})
