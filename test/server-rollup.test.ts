import { afterAll, describe, test } from "bun:test"
import { mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sameSessions, sameTotals } from "./rollup-expect.ts"
import { corpus, DAY, HOUR, NOW, sessionsAt, totalsAt } from "./rollup-kit.ts"
import { opus } from "./server-fixture.ts"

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

describe("rollup equals a full scan", () => {
  const db = corpus()
  test("totals, aligned and unaligned, in two zones and at an earlier clock", () => {
    for (const [now, tz] of [
      [NOW, "UTC"],
      [NOW, "Asia/Kolkata"],
      [NOW - 5 * DAY - 1000, "UTC"],
    ] as const)
      sameTotals(totalsAt(db, now, tz, { budgetMs: INF }), db, now, tz)
  })

  test("sessions over aligned, mid-quarter, closed and all-time ranges, and one model", () => {
    const models = ["openai/small", "anthropic/opus"]
    const reqs = [
      { from: NOW - 7 * DAY, to: NOW },
      { from: NOW - 10 * DAY - 7 * 60_000 - 123, to: NOW },
      { from: NOW - 20 * DAY + 1, to: NOW - 3 * DAY - 5000 },
      { from: 0, to: 1e15 },
      { from: NOW - 30 * DAY, to: NOW, model: "anthropic/opus" },
    ]
    for (const req of reqs)
      sameSessions(sessionsAt(db, NOW, { ...req, models, limit: 20 }, { budgetMs: INF }), db, {
        ...req,
        models,
        limit: 20,
      })
  })
})

describe("incremental", () => {
  test("messages in the hot window and on a new day show up on the next call", () => {
    const db = corpus(NOW, rollupFile("src.db"))
    const path = rollupFile("rollup.db")
    sameTotals(totalsAt(db, NOW, "UTC", { path, budgetMs: INF }), db, NOW, "UTC")
    // In flight: a message in the hot window, then one after NOW that is counted once NOW moves on.
    db.run(
      "INSERT INTO session_message (id, session_id, type, time_created, data) VALUES ('x1', 'r3', 'assistant', ?, ?)",
      [NOW - 3 * HOUR, JSON.stringify({ model: opus, cost: 2, tokens: { input: 4, output: 4 } })],
    )
    db.run(
      "INSERT INTO session_message (id, session_id, type, time_created, data) VALUES ('x2', 'r3', 'assistant', ?, ?)",
      [
        NOW + DAY + 300_000,
        JSON.stringify({ model: opus, cost: 3, tokens: { input: 5, output: 5 } }),
      ],
    )
    sameTotals(totalsAt(db, NOW, "UTC", { path }), db, NOW, "UTC")
    const later = NOW + 2 * DAY
    sameTotals(totalsAt(db, later, "UTC", { path, budgetMs: INF }), db, later, "UTC")
    sameSessions(
      sessionsAt(
        db,
        later,
        { from: NOW, to: later, models: [], limit: 20 },
        { path, budgetMs: INF },
      ),
      db,
      { from: NOW, to: later, models: [], limit: 20 },
    )
  })
})
