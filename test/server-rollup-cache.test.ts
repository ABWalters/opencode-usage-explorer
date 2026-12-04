import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defaultRollupPath } from "../src/server/rollup/index.ts"
import { createUsage } from "../src/server/usage.ts"
import type { SessionsData, Totals } from "../src/types.ts"
import { validOutput } from "./contract-kit.ts"
import { corpus, DAY, NOW } from "./rollup-kit.ts"
import { referenceSessions, referenceTotals } from "./rollup-reference.ts"

const dir = join(tmpdir(), `token-usage-cache-${process.pid}`)
mkdirSync(dir, { recursive: true })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const source = join(dir, "opencode.db")
const cache = join(dir, "rollup.db")
const db = corpus(NOW, source)
db.close()

// The RPC handlers, as the server builds them, with a clock and a chunk counter.
function usage(rollupPath = cache) {
  let chunks = 0
  const u = createUsage({
    path: source,
    rollupPath,
    rollupBudgetMs: Number.POSITIVE_INFINITY,
    onRollupChunk: () => chunks++,
    listModels: async () => [],
    now: () => NOW,
  })
  return { u, chunks: () => chunks }
}

function reference() {
  const d = new (require("bun:sqlite").Database)(source, { readonly: true })
  try {
    return {
      totals: referenceTotals(d, NOW, "UTC"),
      sessions: referenceSessions(d, { from: NOW - 30 * DAY, to: NOW, models: [], limit: 20 }),
    }
  } finally {
    d.close()
  }
}

describe("createUsage over the rollup", () => {
  test("the RPC outputs validate and match a full scan", async () => {
    const { u } = usage()
    const t = validOutput("totals", await u.totals({ tz: "UTC" })) as Totals
    const s = validOutput(
      "sessions",
      await u.sessions({ from: NOW - 30 * DAY, to: NOW, models: [], limit: 20 }),
    ) as SessionsData
    expect(t).toMatchObject({ complete: true })
    expect(s).toMatchObject({ complete: true })
    expect(t.models.map((m) => m.key)).toEqual(reference().totals.models)
    expect(s.total).toEqual(reference().sessions.total)
  })

  test("a second handle over the same file does no back-fill work", async () => {
    rmSync(cache, { force: true })
    const first = usage()
    const a = await first.u.totals({ tz: "UTC" })
    expect(first.chunks()).toBeGreaterThan(0)
    const second = usage()
    const b = await second.u.totals({ tz: "UTC" })
    expect(second.chunks()).toBe(0)
    expect(JSON.stringify(b)).toBe(JSON.stringify(a))
  })

  test("an unwritable rollup path falls back to memory and still answers", async () => {
    const { u } = usage("/dev/null/token-usage/rollup.db")
    const t = validOutput("totals", await u.totals({ tz: "UTC" })) as Totals
    expect(t.complete).toBe(true)
    expect(t.models.map((m) => m.key)).toEqual(reference().totals.models)
  })

  test("a corrupt rollup file is replaced, not an error", async () => {
    for (const side of ["", "-wal", "-shm"]) rmSync(cache + side, { force: true })
    writeFileSync(cache, "this is not a database ".repeat(400))
    const { u } = usage()
    const t = validOutput("totals", await u.totals({ tz: "UTC" })) as Totals
    expect(t.complete).toBe(true)
    expect(t.models.map((m) => m.key)).toEqual(reference().totals.models)
    expect(readFileSync(cache).subarray(0, 15).toString()).toBe("SQLite format 3")
  })
})

describe("defaultRollupPath", () => {
  test("the environment wins; otherwise a cache file per source database", () => {
    expect(defaultRollupPath("/x/opencode.db", { OPENCODE_USAGE_ROLLUP: "/tmp/a.db" })).toBe(
      "/tmp/a.db",
    )
    const path = defaultRollupPath("/x/opencode.db", { XDG_CACHE_HOME: "/cache" })
    expect(path).toMatch(/^\/cache\/opencode\/token-usage\/rollup-[0-9a-f]{10}\.db$/)
    expect(defaultRollupPath("/y/opencode.db", { XDG_CACHE_HOME: "/cache" })).not.toBe(path)
  })
})
