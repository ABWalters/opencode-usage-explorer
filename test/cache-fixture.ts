import { Database } from "bun:sqlite"
/** A fixed instant for every cache test, so windows and idle gaps are exact. */
export const NOW = Date.parse("2026-12-20T12:00:00Z")

/**
 * A synthetic OpenCode database with only the columns the reads use. Every value is invented; no
 * message text, titles or commands are written.
 */
export function createSourceDb(path: string): Database {
  const db = new Database(path)
  db.run(
    `CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, fork_session_id TEXT,
      project_id TEXT, title TEXT, agent TEXT, time_created INTEGER NOT NULL,
      directory TEXT NOT NULL DEFAULT '/work/synthetic-repo')`,
  )
  db.run("CREATE TABLE project (id TEXT PRIMARY KEY, worktree TEXT NOT NULL)")
  db.run(
    `CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL,
      seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL,
      data TEXT NOT NULL)`,
  )
  db.run(
    `CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL, type TEXT NOT NULL, time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (message_id, ordinal))`,
  )
  return db
}

export function addSession(
  db: Database,
  id: string,
  opts: { parent?: string; fork?: string; created: number; project?: string },
) {
  let projectId: string | null = null
  if (opts.project !== undefined) {
    projectId = `project-of-${opts.project}`
    db.run("INSERT OR IGNORE INTO project (id, worktree) VALUES (?, ?)", [projectId, opts.project])
  }
  db.run(
    "INSERT INTO session_v2 (id, parent_id, fork_session_id, project_id, title, agent, time_created) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      id,
      opts.parent ?? null,
      opts.fork ?? null,
      projectId,
      `title of ${id}`,
      "build",
      opts.created,
    ],
  )
}

export function addMessage(
  db: Database,
  session: string,
  seq: number,
  type: string,
  created: number,
  data: Record<string, unknown>,
  updated = created,
): string {
  const id = `${session}-m${seq}`
  db.run(
    "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [id, session, type, seq, created, updated, JSON.stringify(data)],
  )
  return id
}

export type RequestOpts = {
  start: number
  input: number
  cacheRead: number
  cacheWrite: number
  output?: number
  provider?: string
  model?: string
  variant?: string
  finish?: string
  agent?: string
  cost?: number
  /** Omit the tokens object, as an interrupted message has none. */
  noTokens?: boolean
}

export function addRequest(db: Database, session: string, seq: number, opts: RequestOpts): string {
  const model: Record<string, string> = {
    providerID: opts.provider ?? "anthropic",
    id: opts.model ?? "opus",
  }
  if (opts.variant !== undefined) {
    model.variant = opts.variant
  }
  const data: Record<string, unknown> = {
    time: { created: opts.start, completed: opts.start + 1000 },
    model,
    agent: opts.agent ?? "build",
    finish: opts.finish ?? "stop",
    cost: opts.cost ?? 0,
  }
  if (!opts.noTokens) {
    data.tokens = {
      input: opts.input,
      output: opts.output ?? 0,
      reasoning: 0,
      cache: { read: opts.cacheRead, write: opts.cacheWrite },
    }
  }
  return addMessage(db, session, seq, "assistant", opts.start, data)
}

/** A message that is not a request: a notice, a user turn, a compaction or a model switch. */
export function addNotice(
  db: Database,
  session: string,
  seq: number,
  type: "user" | "compaction" | "model-switched" | "system" | "synthetic",
  created: number,
  metadata?: Record<string, unknown>,
): string {
  return addMessage(db, session, seq, type, created, metadata ? { metadata } : {})
}
