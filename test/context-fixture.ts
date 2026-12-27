import type { Database } from "bun:sqlite"
import { addMessage, createSourceDb } from "./cache-fixture.ts"

/**
 * The synthetic database for the starting-context report: the cache fixture's tables plus the two
 * instruction tables. Skill names and prose are invented.
 */
export function createContextDb(path: string): Database {
  const db = createSourceDb(path)
  db.run(`ALTER TABLE session_v2 ADD COLUMN directory TEXT NOT NULL DEFAULT '/work/synthetic-repo'`)
  db.run(
    `CREATE TABLE instruction_state (session_id TEXT PRIMARY KEY, epoch_start INTEGER NOT NULL,
      through_seq INTEGER NOT NULL, initial_values TEXT NOT NULL, current_values TEXT NOT NULL)`,
  )
  db.run("CREATE TABLE instruction_blob (hash TEXT PRIMARY KEY, value TEXT)")
  return db
}

/** Runs a session in the given directory, such as a temporary eval directory. */
export function setDirectory(db: Database, session: string, directory: string) {
  db.run("UPDATE session_v2 SET directory = ? WHERE id = ?", [directory, session])
}

export type Skill = { id: string; name: string; description: string }

/**
 * One session's instruction record. Each key's value is stored as its own blob, and the record
 * maps keys to blob hashes, as OpenCode does. A missing skill list leaves the key out.
 */
export function addRecord(
  db: Database,
  session: string,
  opts: { skills?: Array<Skill>; text?: Record<string, unknown>; epoch?: number },
) {
  const initial: Record<string, string> = {}
  const put = (key: string, value: unknown) => {
    const hash = `${session}:${key}`
    db.run("INSERT OR IGNORE INTO instruction_blob (hash, value) VALUES (?, ?)", [
      hash,
      JSON.stringify(value),
    ])
    initial[key] = hash
  }
  if (opts.skills) {
    put("core/skill-guidance", opts.skills)
  }
  for (const [key, value] of Object.entries(opts.text ?? {})) {
    put(key, value)
  }
  const epoch = opts.epoch ?? 3
  db.run(
    "INSERT INTO instruction_state (session_id, epoch_start, through_seq, initial_values, current_values) VALUES (?, ?, ?, ?, ?)",
    [session, epoch, epoch, JSON.stringify(initial), JSON.stringify(initial)],
  )
}

/** A user turn with its text, as the first user message of a session. */
export function addUserText(
  db: Database,
  session: string,
  seq: number,
  created: number,
  text: string,
) {
  return addMessage(db, session, seq, "user", created, { text })
}

/** A skill tool call stored inline in an assistant message's content. */
export function addInlineSkillLoad(
  db: Database,
  session: string,
  seq: number,
  created: number,
  skill: string,
  status = "completed",
) {
  return addMessage(db, session, seq, "assistant", created, {
    content: [{ type: "tool", name: "skill", state: { status, input: { id: skill } } }],
  })
}

/** A skill the user invoked by name, stored on the user message as OpenCode does. */
export function addUserInvocation(
  db: Database,
  session: string,
  seq: number,
  created: number,
  skill: string,
) {
  return addMessage(db, session, seq, "user", created, {
    text: "Use this skill",
    skills: [{ id: skill, name: skill, text: "", mention: "" }],
  })
}

/** A skill tool call stored as a `tool` part of an assistant message. */
export function addPartSkillLoad(
  db: Database,
  session: string,
  seq: number,
  created: number,
  skill: string,
  status = "completed",
) {
  const message = addMessage(db, session, seq, "assistant", created, {})
  db.run(
    `INSERT INTO session_part (message_id, session_id, ordinal, type, time_created, time_updated, data)
      VALUES (?, ?, 0, 'tool', ?, ?, ?)`,
    [
      message,
      session,
      created,
      created,
      JSON.stringify({ type: "tool", name: "skill", state: { status, input: { id: skill } } }),
    ],
  )
  return message
}
