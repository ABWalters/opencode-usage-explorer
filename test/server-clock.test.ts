import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createUsage } from "../src/server/usage.ts"
import { corpus, DAY, HOUR, NOW } from "./rollup-kit.ts"

const dir = join(tmpdir(), `token-usage-clock-${process.pid}`)
mkdirSync(dir, { recursive: true })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const tokensAt = (rows: { t: number; input: number }[], from: number) =>
  rows.filter((r) => r.t >= from).reduce((n, r) => n + r.input, 0)

describe("the hot window follows the server's clock", () => {
  test("a viewer clock days ahead does not freeze messages still in flight", async () => {
    const source = join(dir, "src.db")
    const db = corpus(NOW, source)
    const u = createUsage({
      path: source,
      rollupPath: join(dir, "rollup.db"),
      rollupBudgetMs: Number.POSITIVE_INFINITY,
      listModels: async () => [],
      now: () => NOW,
    })
    const viewer = NOW + 3 * DAY
    const recent = NOW - HOUR
    // Far from the viewer's now, the answer is bucketed per day.
    const since = Math.floor(recent / DAY) * DAY
    db.run(
      "INSERT INTO session_message (id, session_id, type, time_created, data) VALUES ('live', 'r4', 'assistant', ?, ?)",
      [
        recent,
        JSON.stringify({
          model: { id: "live", providerID: "p" },
          cost: 1,
          tokens: { input: 5, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      ],
    )
    const first = await u.totals({ tz: "UTC", now: viewer })
    expect(first.now).toBe(viewer)
    expect(tokensAt(first.rows, since)).toBeGreaterThanOrEqual(5)
    // The message finishes: its usage changes in place, with the same count of messages.
    db.run(
      "UPDATE session_message SET data = json_set(data, '$.tokens.input', 500) WHERE id = 'live'",
    )
    const second = await u.totals({ tz: "UTC", now: viewer })
    expect(tokensAt(second.rows, since)).toBe(tokensAt(first.rows, since) + 495)
  })
})
