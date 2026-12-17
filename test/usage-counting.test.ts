import { describe, expect, test } from "bun:test"
import { sessionDataset } from "../src/server/db/readers/session.ts"
import { readSessionUsage } from "../src/server/db/readers/sessions.ts"
import { readQuarterModels } from "../src/server/db/readers/totals.ts"
import { fixture, opus } from "./server-fixture.ts"

/** The usage definition: what counts as one message's usage (see `usage.counting-rules`). */
const range = { from: 0, to: 1e6 }
const usage = (input: number, extra: Record<string, number> = {}) => ({
  model: opus,
  cost: 1,
  tokens: { input, output: 0, reasoning: 0, cache: { read: 0, write: 0 }, ...extra },
})
const sum = (rows: Array<{ input: number }>) => rows.reduce((n, r) => n + r.input, 0)

function forked() {
  const f = fixture([
    ["root", "", "Root", "build", "1000"],
    ["fork", "", "Fork", "build", "5000"],
    ["plain", "", "Plain", "build", "9000"],
  ])
  f.db.run("UPDATE session_v2 SET fork_session_id = 'root' WHERE id = 'fork'")
  f.msg("root", "assistant", 2000, usage(10))
  f.msg("root", "assistant", 3000, usage(20))
  // The fork copied both messages in, dated before it started, then did one thing of its own.
  f.msg("fork", "assistant", 2000, usage(10))
  f.msg("fork", "assistant", 3000, usage(20))
  f.msg("fork", "assistant", 5000, usage(1)) // exactly at the fork's start: its own
  f.msg("fork", "assistant", 6000, usage(2))
  // Without a fork parent, a message dated before its session started still counts.
  f.msg("plain", "assistant", 100, usage(4))
  return f.db
}

describe("fork copies", () => {
  test("a forked session's copied messages are counted once, in Totals", async () => {
    expect(sum(readQuarterModels(forked(), range))).toBe(10 + 20 + 1 + 2 + 4)
  })

  test("and in the session list", async () => {
    const { rows } = readSessionUsage(forked(), range)
    expect(
      [...rows].sort((a, b) => a.sid.localeCompare(b.sid)).map((r) => [r.sid, r.tokens]),
    ).toEqual([
      ["fork", 3],
      ["plain", 4],
      ["root", 30],
    ])
  })

  test("and in a session's detail", () => {
    const req = { id: "fork", models: [] }
    const rows = sessionDataset(forked(), req, new Map(), 9999).rows
    expect(rows.map((r) => r.input)).toEqual([1, 2])
  })
})

describe("negative token counts", () => {
  test("count as zero in every read", async () => {
    const f = fixture([["s", "", "S", "build", "0"]])
    f.msg("s", "assistant", 1000, usage(100))
    f.msg("s", "assistant", 2000, {
      ...usage(100),
      tokens: { input: 100, output: -7, reasoning: 0, cache: { read: -50, write: 0 } },
    })
    const [row] = readQuarterModels(f.db, range)
    expect(row).toMatchObject({ input: 200, output: 0, cacheRead: 0 })
    const req = { id: "s", models: [] }
    const ds = sessionDataset(f.db, req, new Map(), 9999)
    expect(ds.rows.map((r) => [r.input, r.output, r.cacheRead])).toEqual([
      [100, 0, 0],
      [100, 0, 0],
    ])
  })
})

describe("compaction messages", () => {
  test("are not usage: only assistant messages count, but a compaction is still counted as one", async () => {
    const f = fixture([["s", "", "S", "build", "0"]])
    f.msg("s", "assistant", 1000, usage(5))
    f.msg("s", "compaction", 2000, usage(7))
    expect(sum(readQuarterModels(f.db, range))).toBe(5)
    const { rows } = readSessionUsage(f.db, range)
    expect(rows.map((r) => [r.sid, r.tokens])).toEqual([["s", 5]])
    const ds = sessionDataset(f.db, { id: "s", models: [] }, new Map(), 9999)
    expect(ds.sessions[0]?.compactions).toBe(1)
    expect(ds.rows.map((r) => r.input)).toEqual([5])
  })
})
