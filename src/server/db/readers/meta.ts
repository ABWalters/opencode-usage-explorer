import type { Database } from "bun:sqlite"

export type SessionMeta = {
  id: string
  parent_id: string | null
  title: string | null
  agent: string | null
  created: number | null
}

export function readMeta(db: Database): Array<SessionMeta> {
  return db
    .query("SELECT id, parent_id, title, agent, time_created AS created FROM session_v2")
    .all() as Array<SessionMeta>
}
