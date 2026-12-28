import { Database } from "bun:sqlite"

export const opus = { id: "opus", providerID: "anthropic", variant: "high" }
export const small = { id: "small", providerID: "openai" }
export const tokens = (input: number, output: number) => ({
  input,
  output,
  reasoning: 1,
  cache: { read: 10, write: 2 },
})

export function fixture(sessions: Array<Array<string>> = [], path = ":memory:") {
  const db = new Database(path)
  db.run(
    "CREATE TABLE session_v2 (id TEXT, parent_id TEXT, fork_session_id TEXT, project_id TEXT, title TEXT, agent TEXT, time_created INTEGER, directory TEXT NOT NULL DEFAULT '/work/synthetic-repo')",
  )
  db.run("CREATE TABLE project (id TEXT, worktree TEXT)")
  db.run(
    "CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)",
  )
  db.run(
    "CREATE TABLE session_part (message_id TEXT, session_id TEXT, ordinal INTEGER, type TEXT, data TEXT)",
  )
  for (const s of sessions) {
    db.run(
      "INSERT INTO session_v2 (id, parent_id, fork_session_id, project_id, title, agent, time_created) VALUES (?, ?, NULL, NULL, ?, ?, ?)",
      [s[0] ?? null, s[1] || null, s[2] ?? null, s[3] ?? null, Number(s[4])],
    )
  }
  let n = 0
  const msg = (session: string, type: string, time: number, data: unknown) =>
    db.run("INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)", [
      String(++n),
      session,
      type,
      time,
      time,
      JSON.stringify(data),
    ])
  return { db, msg }
}

// root -> child -> grand, plus an unrelated session. Times are small epoch values, so a wide range covers them.
export function tree() {
  const f = fixture([
    ["root", "", "Root", "build", "900"],
    ["child", "root", "Child", "worker", "1500"],
    ["grand", "child", "Grand", "explore", "2200"],
    ["other", "", "Other", "", "2900"],
  ])
  f.db.run("UPDATE session_v2 SET agent = NULL WHERE agent = ''")
  f.msg("root", "assistant", 1000, {
    agent: "build",
    model: opus,
    cost: 1,
    tokens: tokens(5, 6),
    content: [{ type: "tool", name: "read" }, { type: "text" }],
  })
  f.msg("child", "assistant", 2000, {
    agent: "worker",
    time: { completed: 2300 },
    model: { ...opus, variant: "default" },
    cost: 2,
    tokens: tokens(7, 8),
    content: [
      { type: "tool", name: "read" },
      { type: "tool", name: "shell" },
    ],
  })
  f.msg("grand", "assistant", 2500, {
    agent: "explore",
    model: opus,
    cost: 3,
    tokens: tokens(2, 2),
    content: [{ type: "tool", name: "grep" }],
  })
  f.msg("other", "assistant", 3000, { model: small, cost: 0, tokens: tokens(1, 1), content: [] })
  f.msg("root", "compaction", 4000, { model: opus, cost: 0.5, tokens: tokens(9, 9) })
  f.msg("root", "assistant", 5000, { model: opus, content: [] }) // unfinished: no tokens
  f.msg("root", "user", 6000, { text: "hi" })
  return f.db
}

/**
 * The two columns the CLI store reads that the plugin's fixtures omit: a message sequence number
 * and a part update time. Call it on a fixture that the store will read.
 */
export function addStoreColumns(db: Database) {
  db.run("ALTER TABLE session_message ADD COLUMN seq INTEGER")
  db.run("UPDATE session_message SET seq = rowid")
  db.run("ALTER TABLE session_part ADD COLUMN time_updated INTEGER")
}
