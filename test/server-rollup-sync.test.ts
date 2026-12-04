import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sameSessions, sameTotals } from "./rollup-expect.ts"
import { corpus, DAY, NOW, sessionsAt, totalsAt } from "./rollup-kit.ts"
import { fixture, opus } from "./server-fixture.ts"

const INF = Number.POSITIVE_INFINITY

const dirs: string[] = []
/** A fresh rollup file path in a temp dir, removed after the run. */
function rollupFile(name: string) {
  const dir = join(tmpdir(), `token-usage-rollup-${process.pid}-${dirs.length}`)
  if (!dirs.includes(dir)) mkdirSync(dir, { recursive: true })
  dirs.push(dir)
  return join(dir, name)
}
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

describe("back-fill", () => {
  test("a zero budget serves the newest data first and converges", () => {
    const db = corpus(NOW, rollupFile("src.db"))
    const path = rollupFile("rollup.db")
    const first = totalsAt(db, NOW, "UTC", { path, budgetMs: 0 })
    expect(first.complete).toBe(false)
    // The newest day is already there; the oldest is not yet.
    expect(first.rows.some((r) => r.t >= NOW - DAY)).toBe(true)
    let last = first
    let calls = 1
    while (!last.complete && calls < 1500) {
      last = totalsAt(db, NOW, "UTC", { path, budgetMs: 0 })
      calls++
    }
    expect(last.complete).toBe(true)
    expect(calls).toBeGreaterThan(3)
    sameTotals(last, db, NOW, "UTC")
  })
})

describe("the rollup notices changed history", () => {
  test("a deleted and an imported old message trigger a rebuild", () => {
    const db = corpus(NOW, rollupFile("src.db"))
    const path = rollupFile("rollup.db")
    sameTotals(totalsAt(db, NOW, "UTC", { path, budgetMs: INF }), db, NOW, "UTC")
    db.run(
      "DELETE FROM session_message WHERE id = (SELECT id FROM session_message WHERE time_created < ? AND type = 'assistant' LIMIT 1)",
      [NOW - 10 * DAY],
    )
    db.run(
      "INSERT INTO session_message (id, session_id, type, time_created, data) VALUES ('old', 'r2', 'assistant', ?, ?)",
      [
        NOW - 20 * DAY + 5,
        JSON.stringify({ model: opus, cost: 7, tokens: { input: 8, output: 8 } }),
      ],
    )
    sameTotals(totalsAt(db, NOW, "UTC", { path, budgetMs: INF }), db, NOW, "UTC")
    sameSessions(
      sessionsAt(db, NOW, { from: 0, to: 1e15, models: [], limit: 50 }, { path, budgetMs: INF }),
      db,
      { from: 0, to: 1e15, models: [], limit: 50 },
    )
  })
})

test("an empty source is complete at once", () => {
  const db = fixture([]).db
  const t = totalsAt(db, NOW, "UTC", { budgetMs: 0 })
  expect(t).toMatchObject({ complete: true, rows: [], models: [] })
})
