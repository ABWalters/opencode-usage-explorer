import type { Database } from "bun:sqlite"
import { describe, expect, test } from "bun:test"
import { readToolCounts } from "../src/server/db/readers/session-rows.ts"
import { readToolRows } from "../src/server/db/readers/tools/raw.ts"
import { fixture } from "./server-fixture.ts"

/** A tool call stored as a `session_part` row (the part form, not the inline form). */
function addPart(db: Database, time: number, ordinal: number, item: unknown) {
  const msg = db
    .query("SELECT id, session_id FROM session_message WHERE time_created = ?")
    .get(time) as {
    id: string
    session_id: string
  }
  db.run("INSERT INTO session_part VALUES (?, ?, ?, 'tool', ?)", [
    msg.id,
    msg.session_id,
    ordinal,
    JSON.stringify(item),
  ])
}

/**
 * Inline form: `root` at 1000 keeps two calls in `$.content`. Part form: `root` at 2000 has its
 * calls only as `session_part` rows, and `child` at 3000 has one of each. A user message's part is
 * not counted.
 */
function mixedDb() {
  const f = fixture([
    ["root", "", "Root", "build", "900"],
    ["child", "root", "Child", "worker", "1500"],
  ])
  f.db.run("UPDATE session_v2 SET parent_id = NULL WHERE parent_id = ''")
  f.msg("root", "assistant", 1000, {
    content: [
      { type: "tool", name: "read", state: { status: "completed", input: { filePath: "a.ts" } } },
      { type: "tool", name: "shell", state: { status: "error", input: { command: "ls" } } },
    ],
  })
  f.msg("root", "assistant", 2000, { content: [{ type: "text", text: "working" }] })
  addPart(f.db, 2000, 1, {
    type: "tool",
    id: "t1",
    name: "grep",
    state: { status: "completed", input: { pattern: "TODO" }, content: [{ text: "abcd" }] },
    time: { created: 2100, ran: 2200, completed: 2700 },
  })
  addPart(f.db, 2000, 2, {
    type: "tool",
    id: "t2",
    name: "read",
    state: { status: "completed", input: { filePath: "b.ts" } },
    time: { created: 2300, ran: 2310, completed: 2320 },
  })
  f.msg("child", "assistant", 3000, {
    content: [{ type: "tool", name: "shell", state: { status: "completed", input: {} } }],
  })
  f.msg("child", "user", 3500, { content: [] })
  addPart(f.db, 3500, 1, { type: "tool", name: "ignored", state: { status: "completed" } })
  return f.db
}

describe("tool calls stored inline or as session_part rows", () => {
  test("counts both shapes once each, per tool name", () => {
    const db = mixedDb()
    expect(readToolCounts(db, ["root"])).toEqual({ read: 2, shell: 1, grep: 1 })
    expect(readToolCounts(db, ["root", "child"])).toEqual({ read: 2, shell: 2, grep: 1 })
  })

  test("raw rows come from both shapes, timed from the part's own clock when it has one", () => {
    const rows = readToolRows(mixedDb(), ["root", "child"])
    expect(rows.map((r) => [r.u, r.tool, r.at, r.status])).toEqual([
      [0, "read", 1000, "ok"],
      [0, "shell", 1000, "error"],
      [0, "grep", 2100, "ok"],
      [0, "read", 2300, "ok"],
      [1, "shell", 3000, "ok"],
    ])
    expect(rows[2]).toMatchObject({ label: "TODO", ms: 500, chars: 4 })
  })
})
