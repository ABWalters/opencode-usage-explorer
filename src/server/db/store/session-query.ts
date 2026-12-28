import type { Database } from "bun:sqlite"
import { tempScope } from "./query.ts"
import type { Window } from "./query.ts"

/** One usable request of a session, as the session report reads it for agents and models. */
export type MemberRequest = {
  session_id: string
  started: number
  ended: number
  agent: string
  provider: string | null
  model: string | null
  tokens: number
  /** Prompt tokens: fresh input plus cache reads and writes. */
  prompt: number
  cost: number
}

/**
 * One counted request of a session, usable or not: an interrupted one still ran. Fork copies are
 * not counted, so they never appear here. `tokens` is 0 for a request without a token count.
 */
export type MemberWork = MemberRequest & { usable: number; finish: string }

/** One notice that the session timeline shows: a user turn, a child's result, or a compaction. */
export type MemberEvent = {
  session_id: string
  kind: string
  created: number
  ended: number
  cost: number
  tokens: number
}

/** The events the timeline and the compaction counts read. Other kinds are not shown. */
const SHOWN_KINDS = ["user", "subagent", "compaction"] as const

const marksOf = (ids: Array<string>) => ids.map(() => "?").join(",")

/** The usable requests of the given sessions in the window, oldest first. */
export function memberRequests(
  db: Database,
  ids: Array<string>,
  window: Window,
): Array<MemberRequest> {
  if (ids.length === 0) {
    return []
  }
  return db
    .query(
      `SELECT r.session_id, r.started, r.ended, r.agent, r.provider, r.model,
        r.input + r.output + r.reasoning + r.cache_read + r.cache_write AS tokens,
        r.input + r.cache_read + r.cache_write AS prompt, r.cost
      FROM requests r
      WHERE r.usable = 1 AND r.created >= ? AND r.created <= ? AND r.session_id IN (${marksOf(ids)})${tempScope(window, "r.session_id")}
      ORDER BY r.started, r.session_id, r.seq`,
    )
    .all(window.from, window.to, ...ids) as Array<MemberRequest>
}

/**
 * The counted requests of the given sessions that were running at some point in the window: each
 * one from its start to its end, usable or not. A request that began before the window and ended in
 * it counts, so the window's first moments are covered by work that started earlier.
 */
export function memberWork(db: Database, ids: Array<string>, window: Window): Array<MemberWork> {
  if (ids.length === 0) {
    return []
  }
  return db
    .query(
      `SELECT r.session_id, r.started, r.ended, r.agent, r.provider, r.model, r.usable, r.finish,
        r.input + r.output + r.reasoning + r.cache_read + r.cache_write AS tokens,
        r.input + r.cache_read + r.cache_write AS prompt, r.cost
      FROM requests r
      WHERE r.counted = 1 AND r.started <= ? AND r.ended >= ? AND r.session_id IN (${marksOf(ids)})${tempScope(window, "r.session_id")}
      ORDER BY r.started, r.session_id, r.seq`,
    )
    .all(window.to, window.from, ...ids) as Array<MemberWork>
}

/** The shown events of the given sessions in the window, oldest first. */
export function memberEvents(db: Database, ids: Array<string>, window: Window): Array<MemberEvent> {
  if (ids.length === 0) {
    return []
  }
  const kinds = SHOWN_KINDS.map(() => "?").join(",")
  return db
    .query(
      `SELECT e.session_id, e.kind, e.created, e.ended, e.cost, e.tokens
      FROM events e
      WHERE e.kind IN (${kinds}) AND e.created >= ? AND e.created <= ?
        AND e.session_id IN (${marksOf(ids)})${tempScope(window, "e.session_id")}
      ORDER BY e.created, e.session_id, e.seq`,
    )
    .all(...SHOWN_KINDS, window.from, window.to, ...ids) as Array<MemberEvent>
}
