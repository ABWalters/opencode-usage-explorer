import type { Database } from "bun:sqlite"
import type { EventCompaction, EventRequest, TimedRequest } from "../../../model/events.ts"
import type { TokenTypes } from "../../../model/usage-groups.ts"
import { tempScope } from "./query.ts"
import type { Window } from "./query.ts"

const marksOf = (ids: Array<string>) => ids.map(() => "?").join(",")

/** The columns a request row is read with; `usable` and `tokens` are added where a reader needs them. */
const REQUEST_COLUMNS = `r.session_id, r.message_id, r.started, r.ended, r.agent, r.provider, r.model,
  r.variant, r.input, r.output, r.reasoning, r.cache_read, r.cache_write, r.cost, r.finish`

type RequestRow = {
  session_id: string
  message_id: string
  started: number
  ended: number
  agent: string
  provider: string
  model: string
  variant: string
  input: number
  output: number
  reasoning: number
  cache_read: number
  cache_write: number
  cost: number
  finish: string
}

function requestOf(row: RequestRow): EventRequest {
  return {
    session: row.session_id,
    message: row.message_id,
    started: row.started,
    ended: row.ended,
    agent: row.agent,
    provider: row.provider,
    model: row.model,
    variant: row.variant,
    // The first token is read live with the messages, so it is null here until the caller joins it.
    firstToken: null,
    types: tokenTypesOf(row),
    cost: row.cost,
    finish: row.finish,
  }
}

/** The usable requests of the given sessions created in the window, oldest first. */
export function eventRequests(
  db: Database,
  ids: Array<string>,
  window: Window,
): Array<EventRequest> {
  if (ids.length === 0) {
    return []
  }
  const rows = db
    .query(
      `SELECT ${REQUEST_COLUMNS}
      FROM requests r
      WHERE r.usable = 1 AND r.created >= ? AND r.created <= ? AND r.session_id IN (${marksOf(ids)})${tempScope(window, "r.session_id")}
      ORDER BY r.ended, r.session_id, r.seq`,
    )
    .all(window.from, window.to, ...ids) as Array<RequestRow>
  return rows.map(requestOf)
}

/** The counted requests of the given sessions running in the window, oldest first. */
export function eventTimedRequests(
  db: Database,
  ids: Array<string>,
  window: Window,
): Array<TimedRequest> {
  if (ids.length === 0) {
    return []
  }
  const rows = db
    .query(
      `SELECT ${REQUEST_COLUMNS}, r.usable,
        r.input + r.output + r.reasoning + r.cache_read + r.cache_write AS tokens
      FROM requests r
      WHERE r.counted = 1 AND r.started <= ? AND r.ended >= ? AND r.session_id IN (${marksOf(ids)})${tempScope(window, "r.session_id")}
      ORDER BY r.ended, r.session_id, r.seq`,
    )
    .all(window.to, window.from, ...ids) as Array<RequestRow & { usable: number; tokens: number }>
  return rows.map((row) => ({
    session: row.session_id,
    message: row.message_id,
    started: row.started,
    ended: row.ended,
    tokens: row.tokens,
    finish: row.finish,
    usable: row.usable === 1 ? requestOf(row) : null,
  }))
}

function tokenTypesOf(row: {
  input: number
  output: number
  reasoning: number
  cache_read: number
  cache_write: number
}): TokenTypes {
  return {
    input: row.input,
    output: row.output,
    reasoning: row.reasoning,
    cacheRead: row.cache_read,
    cacheWrite: row.cache_write,
  }
}

/** The compactions of the given sessions created in the window, oldest first. */
export function eventCompactions(
  db: Database,
  ids: Array<string>,
  window: Window,
): Array<EventCompaction> {
  if (ids.length === 0) {
    return []
  }
  const rows = db
    .query(
      `SELECT e.session_id, e.message_id, e.created, e.ended, e.provider, e.model, e.cost, e.tokens
      FROM events e
      WHERE e.kind = 'compaction' AND e.created >= ? AND e.created <= ? AND e.session_id IN (${marksOf(ids)})${tempScope(window, "e.session_id")}
      ORDER BY e.created, e.session_id, e.seq`,
    )
    .all(window.from, window.to, ...ids) as Array<{
    session_id: string
    message_id: string
    created: number
    ended: number
    provider: string | null
    model: string | null
    cost: number
    tokens: number
  }>
  return rows.map((row) => ({
    session: row.session_id,
    message: row.message_id,
    created: row.created,
    ended: row.ended,
    provider: row.provider,
    model: row.model,
    cost: row.cost,
    tokens: row.tokens,
  }))
}
