import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { QUARTER } from "../src/server/db/usage-sql.ts"
import { withRollup } from "../src/server/rollup/index.ts"
import { backStart } from "../src/server/rollup/source.ts"
import { openStore, readMeta } from "../src/server/rollup/store.ts"
import { quarterDown, TARGET_ROWS } from "../src/server/rollup/window.ts"
import { sameTotals } from "./rollup-expect.ts"
import { corpus, DAY, NOW, rollupTotals } from "./rollup-kit.ts"
import { opus } from "./server-fixture.ts"

const dir = join(tmpdir(), `token-usage-indexer-${process.pid}`)
mkdirSync(dir, { recursive: true })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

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
      rollupTotals(r, "UTC"),
    )
    const first = openStore(path)
    const edge = (readMeta(first) as { lo: number }).lo
    first.close()
    const midQuarter = edge % QUARTER !== 0
    for (let i = 0; i < 2000 && !t.complete; i++)
      t = withRollup(db, "m", { path, now: NOW, budgetMs: 0, onChunk: () => chunks++ }, (r) =>
        rollupTotals(r, "UTC"),
      )
    expect(t.complete).toBe(true)
    // 3000 messages at 200 a chunk: at least 15 chunks, and their edges fall inside quarters.
    expect(chunks).toBeGreaterThanOrEqual(15)
    expect(midQuarter).toBe(true)
    sameTotals(t, db, NOW, "UTC")
  })
})
