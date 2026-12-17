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

/** Follows `parent_id` to the root; the visited guard stops a cycle. */
export function rootOf(id: string, parents: Map<string, string | null>): string {
  const seen = new Set<string>()
  let cur = id
  while (!seen.has(cur)) {
    seen.add(cur)
    const parent = parents.get(cur)
    if (!parent || !parents.has(parent)) {
      break
    }
    cur = parent
  }
  return cur
}
