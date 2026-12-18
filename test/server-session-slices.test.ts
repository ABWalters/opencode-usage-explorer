import { Database } from "bun:sqlite"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"
import { summarize } from "../src/model/summary.ts"
import { openReadonly } from "../src/server/db/open.ts"
import { readSessionDetail } from "../src/server/db/readers.ts"
import { foldTotals } from "../src/server/totals.ts"
import { sessionAt } from "./usage-kit.ts"
import { validOutput } from "./contract-kit.ts"
import { fixture, opus, small, tokens, tree } from "./server-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import type { Slice } from "../src/wire/totals.ts"

const NOW = 10_000
/** Month is 0-based, as in Date.UTC. */
const utc = (month: number, day: number, hour = 0) => Date.UTC(2026, month, day, hour)
const models = ["openai/small", "anthropic/opus"]

/** The tokens a slice holds: input, output, reasoning and both cache counts. */
const sliceTokens = (r: Slice) => r.input + r.output + r.reasoning + r.cacheRead + r.cacheWrite

describe("session slices", () => {
  test("the slices add up to the detail's tokens and cost, subagents included", async () => {
    const s = await sessionAt(tree(), NOW, { id: "root", models, tz: "UTC" })
    validOutput("session", s)
    const detail = s.detail
    if (!detail) {
      throw new Error("no detail")
    }
    expect(s.slices.rows.reduce((n, r) => n + sliceTokens(r), 0)).toBe(detail.tokens)
    expect(s.slices.rows.reduce((n, r) => n + r.cost, 0)).toBeCloseTo(detail.cost)
  })

  test("the agents are the tree's: the root's and the subagents' agent names", async () => {
    const s = await sessionAt(tree(), NOW, { id: "root", models, tz: "UTC" })
    expect(s.slices.agents.map((a) => a.name).sort()).toEqual(["build", "explore", "worker"])
    // Indexes are local to this response.
    for (const r of s.slices.rows) {
      expect(r.m).toBeLessThan(s.slices.models.length)
      expect(r.a).toBeLessThan(s.slices.agents.length)
    }
  })

  test("a session's slices span its whole life, not only the last 30 days", async () => {
    const f = fixture([["s", "", "Long", "build", "0"]])
    f.msg("s", "assistant", utc(0, 1), { model: opus, cost: 1, tokens: tokens(1, 1) })
    f.msg("s", "assistant", utc(1, 20), { model: opus, cost: 2, tokens: tokens(1, 1) })
    f.msg("s", "assistant", utc(5, 1), { model: small, cost: 4, tokens: tokens(1, 1) })
    const s = await sessionAt(f.db, NOW, { id: "s", models, tz: "UTC" })
    expect(s.slices.rows.map((r) => [r.t, r.cost])).toEqual([
      [utc(0, 1), 1],
      [utc(1, 20), 2],
      [utc(5, 1), 4],
    ])
    expect(s.detail?.cost).toBe(7)
  })

  test("each slice is bucketed by the viewer's local day", async () => {
    // 03:00 UTC on 10 March 2026: still 9 March in Los Angeles, already 10 March in Berlin.
    const f = fixture([["s", "", "Solo", "build", "0"]])
    f.msg("s", "assistant", utc(2, 10, 3), { model: opus, cost: 1, tokens: tokens(1, 1) })
    const la = await sessionAt(f.db, NOW, { id: "s", models, tz: "America/Los_Angeles" })
    expect(la.slices.rows.map((r) => r.t)).toEqual([utc(2, 9, 7)])
    const berlin = await sessionAt(f.db, NOW, { id: "s", models, tz: "Europe/Berlin" })
    expect(berlin.slices.rows.map((r) => r.t)).toEqual([utc(2, 9, 23)])
  })

  test("a session without messages has no slices", async () => {
    const f = fixture([["s", "", "Empty", "build", "0"]])
    const s = await sessionAt(f.db, NOW, { id: "s", models, tz: "UTC" })
    expect(s.slices).toEqual({ models: [], agents: [], rows: [] })
  })
})

describe("session detail and slices read one snapshot", () => {
  test("a message written between the reads of one detail is in neither or both", () => {
    const { dir, cleanup } = withTempDir("session-snapshot-")
    const path = join(dir, "opencode.db")
    // WAL lets a writer commit while the reader holds its snapshot, as OpenCode does.
    writeFileSync(path, tree().serialize())
    const writer = new Database(path)
    writer.run("PRAGMA journal_mode = WAL")
    const reader = openReadonly(path)
    try {
      let written = 0
      const writeMessage = () => {
        written++
        writer.run("INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)", [
          `w${written}`,
          "root",
          "assistant",
          2800,
          2800,
          JSON.stringify({ agent: "build", model: opus, cost: 100, tokens: tokens(1000, 0) }),
        ])
      }
      // Each read is preceded by a write from another connection, so a read that takes its own
      // snapshot would see rows that the earlier reads did not.
      const racing = {
        run: (sql: string) => reader.run(sql),
        query: (sql: string) => {
          writeMessage()
          return reader.query(sql)
        },
      } as unknown as Database
      const read = readSessionDetail(racing, {
        req: { id: "root", models, tz: "UTC" },
        rates: [],
        now: NOW,
      })
      expect(written).toBeGreaterThan(1)
      const own = summarize(read.dataset, "UTC").detail
      if (!own) {
        throw new Error("no detail")
      }
      const slices = foldTotals(read.slices, "UTC", "day")
      expect(slices.rows.reduce((n, r) => n + sliceTokens(r), 0)).toBe(own.tokens)
      expect(slices.rows.reduce((n, r) => n + r.cost, 0)).toBeCloseTo(own.cost)
    } finally {
      reader.close()
      writer.close()
      cleanup()
    }
  })
})
