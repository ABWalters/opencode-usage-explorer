import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openReadonly } from "../src/server/db/open.ts"
import { QUARTER } from "../src/server/db/usage-sql.ts"
import { withRollup } from "../src/server/rollup/index.ts"
import { indexing, startIndexer } from "../src/server/rollup/indexer.ts"
import { backStart } from "../src/server/rollup/source.ts"
import { openStore, readMeta } from "../src/server/rollup/store.ts"
import { indexRollup } from "../src/server/rollup/sync.ts"
import { quarterDown, TARGET_ROWS } from "../src/server/rollup/window.ts"
import { readTotals } from "../src/server/totals.ts"
import { createUsage } from "../src/server/usage.ts"
import { sameTotals } from "./rollup-expect.ts"
import { corpus, DAY, NOW } from "./rollup-kit.ts"
import { opus } from "./server-fixture.ts"

const dir = join(tmpdir(), `token-usage-indexer-${process.pid}`)
mkdirSync(dir, { recursive: true })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const tick = () => new Promise<void>((r) => setTimeout(r, 0))

/** Yields to the event loop until `done` holds: the indexer runs on timers. */
async function until(done: () => boolean, ms = 20_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error("timed out waiting for the indexer")
    await tick()
  }
}

describe("a back-fill chunk is capped by rows", () => {
  const data = JSON.stringify({ model: opus, cost: 1, tokens: { input: 1, output: 1 } })

  test("a sparse window holds at most TARGET_ROWS messages", () => {
    const db = corpus(NOW, join(dir, "sparse.db"))
    const lo = quarterDown(NOW - 4 * DAY)
    const put = db.prepare(
      "INSERT INTO session_message (id, session_id, type, time_created, data) VALUES (?, 'r2', 'assistant', ?, ?)",
    )
    // One message a minute for 25 hours: the window above `lo` holds far more than TARGET_ROWS.
    for (let i = 0; i < 3 * TARGET_ROWS; i++) put.run(`s${i}`, lo - DAY + i * 60_000, data)
    const start = backStart(db, lo - 2 * DAY, lo, DAY, TARGET_ROWS)
    const held = db
      .query(
        "SELECT count(*) AS n FROM session_message WHERE time_created >= ? AND time_created < ?",
      )
      .get(start, lo) as { n: number }
    expect(start).toBeLessThan(lo)
    expect(start).toBeGreaterThan(lo - DAY)
    expect(held.n).toBeGreaterThan(0)
    expect(held.n).toBeLessThanOrEqual(TARGET_ROWS)
  })

  test("a dense quarter splits by minute, so a chunk stays near TARGET_ROWS", () => {
    const db = corpus(NOW, join(dir, "dense.db"))
    const lo = quarterDown(NOW - 4 * DAY)
    const put = db.prepare(
      "INSERT INTO session_message (id, session_id, type, time_created, data) VALUES (?, 'r2', 'assistant', ?, ?)",
    )
    // Twice TARGET_ROWS messages spread evenly over the quarter below `lo` (about 27 a minute).
    for (let i = 0; i < 2 * TARGET_ROWS; i++)
      put.run(`d${i}`, lo - QUARTER + Math.floor((i * QUARTER) / (2 * TARGET_ROWS)), data)
    const start = backStart(db, lo - 2 * DAY, lo, DAY, TARGET_ROWS)
    const held = db
      .query(
        "SELECT count(*) AS n FROM session_message WHERE time_created >= ? AND time_created < ?",
      )
      .get(start, lo) as { n: number }
    expect(start).toBeGreaterThan(lo - QUARTER)
    expect(held.n).toBeLessThanOrEqual(TARGET_ROWS)
  })
})

describe("a rollup built in minute chunks", () => {
  test("matches the source, with quarters that span several chunks", () => {
    const db = corpus(NOW, join(dir, "minutes.db"))
    const put = db.prepare(
      "INSERT INTO session_message (id, session_id, type, time_created, data) VALUES (?, 'r2', 'assistant', ?, ?)",
    )
    // About 3000 messages, one every 37 s: quarters hold ~24 each and the chunks cut through them.
    for (let i = 0; i < 3000; i++) {
      const tokens = { input: (i % 7) + 1, output: 2 }
      put.run(
        `m${i}`,
        NOW - 3 * DAY + i * 37_000,
        JSON.stringify({ model: opus, cost: 0.5, tokens }),
      )
    }
    const path = join(dir, "minutes-rollup.db")
    let chunks = 0
    let t = withRollup(db, "m", { path, now: NOW, budgetMs: 0, onChunk: () => chunks++ }, (r) =>
      readTotals(r, "UTC"),
    )
    const first = openStore(path)
    const edge = (readMeta(first) as { lo: number }).lo
    first.close()
    const midQuarter = edge % QUARTER !== 0
    for (let i = 0; i < 2000 && !t.complete; i++)
      t = withRollup(db, "m", { path, now: NOW, budgetMs: 0, onChunk: () => chunks++ }, (r) =>
        readTotals(r, "UTC"),
      )
    expect(t.complete).toBe(true)
    // 3000 messages at 200 a chunk: at least 15 chunks, and their edges fall inside quarters.
    expect(chunks).toBeGreaterThanOrEqual(15)
    expect(midQuarter).toBe(true)
    sameTotals(t, db, NOW, "UTC")
  })
})

describe("the background indexer", () => {
  test("one call starts it and it runs to complete with no further calls", async () => {
    const source = join(dir, "one.db")
    const db = corpus(NOW, source)
    const rollupPath = join(dir, "one-rollup.db")
    const u = createUsage({
      path: source,
      rollupPath,
      listModels: async () => [],
      now: () => NOW,
    })
    const first = await u.totals({ tz: "UTC" })
    expect(first.complete).toBe(false)
    await until(() => !indexing(rollupPath))
    // Nothing else called the server: the indexer alone finished the back-fill.
    const later = withRollup(db, "one", { path: rollupPath, now: NOW, budgetMs: 0 }, (r) =>
      readTotals(r, "UTC"),
    )
    expect(later.complete).toBe(true)
    sameTotals(later, db, NOW, "UTC")
  })

  test("two indexers on one file converge", () => {
    const source = join(dir, "two.db")
    const db = corpus(NOW, source)
    const rollupPath = join(dir, "two-rollup.db")
    const src = openReadonly(source)
    const a = openStore(rollupPath)
    const b = openStore(rollupPath)
    let aDone = false
    let bDone = false
    // Each chunk of A lets B commit one slice, so A's next write races B's and must re-plan.
    for (let i = 0; i < 2000 && !(aDone && bDone); i++) {
      if (!aDone) {
        aDone = indexRollup(src, a, NOW, {
          budgetMs: 0,
          onChunk: () => {
            if (!bDone) bDone = indexRollup(src, b, NOW, { budgetMs: 0 })
          },
        })
      }
      if (!bDone) bDone = indexRollup(src, b, NOW, { budgetMs: 0 })
    }
    expect(aDone && bDone).toBe(true)
    a.close()
    b.close()
    src.close()
    const t = withRollup(db, "two", { path: rollupPath, now: NOW, budgetMs: 0 }, (r) =>
      readTotals(r, "UTC"),
    )
    expect(t.complete).toBe(true)
    sameTotals(t, db, NOW, "UTC")
  })

  test("a request is answered between slices of a long back-fill", async () => {
    const source = join(dir, "busy.db")
    const db = corpus(NOW, source)
    const rollupPath = join(dir, "busy-rollup.db")
    const u = createUsage({
      path: source,
      rollupPath,
      listModels: async () => [],
      now: () => NOW,
    })
    // One chunk per slice, so the back-fill stays in progress across several requests.
    startIndexer({ sourcePath: source, rollupPath, now: () => NOW, sliceMs: 0 })
    await tick()
    expect(indexing(rollupPath)).toBe(true)
    const started = performance.now()
    const answer = await u.totals({ tz: "UTC" })
    const took = performance.now() - started
    expect(answer.rows.length).toBeGreaterThan(0)
    expect(indexing(rollupPath)).toBe(true)
    expect(took).toBeLessThan(1000)
    await until(() => !indexing(rollupPath))
    const t = withRollup(db, "busy", { path: rollupPath, now: NOW, budgetMs: 0 }, (r) =>
      readTotals(r, "UTC"),
    )
    sameTotals(t, db, NOW, "UTC")
  })
})
