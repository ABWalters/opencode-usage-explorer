import type { Database } from "bun:sqlite"
import type { ToolCallRow } from "../../../model/tools/types.ts"
import { readToolRows } from "./tools/raw.ts"
import type { RawReadOptions } from "./tools/raw.ts"

/** Sessions read per query, which keeps each IN list well under SQLite's parameter limit. */
const BATCH = 400

/** A tool call and the session that made it. */
export type SessionToolCall = ToolCallRow & { session: string }

/**
 * The start of each forked session in the batch, keyed by ID. A fork's earlier messages are copies
 * of its parent's; a call made before the fork began is a copy, so it is not the fork's own work.
 */
export function forkStarts(db: Database, ids: Array<string>): Map<string, number> {
  const marks = ids.map(() => "?").join(",")
  const rows = db
    .query(
      `SELECT id, time_created AS started FROM session_v2
      WHERE fork_session_id IS NOT NULL AND id IN (${marks})`,
    )
    .all(...ids) as Array<{ id: string; started: number }>
  return new Map(rows.map((row) => [row.id, row.started]))
}

/**
 * The tool calls of the given sessions that were created in `[from, to]` (ms), each tagged with its
 * session. Calls a fork inherited from its parent are left out. Reads the same rows as the
 * tool-call tab, with secrets masked and labels cut.
 */
export function readSessionToolCalls(
  db: Database,
  ids: Array<string>,
  range: { from: number; to: number },
  options: RawReadOptions = {},
): Array<SessionToolCall> {
  const calls: Array<SessionToolCall> = []
  for (let start = 0; start < ids.length; start += BATCH) {
    const batch = ids.slice(start, start + BATCH)
    const forks = forkStarts(db, batch)
    for (const row of readToolRows(db, batch, options)) {
      const session = batch[row.u] ?? ""
      const forkedAt = forks.get(session)
      const inherited = forkedAt !== undefined && row.at < forkedAt
      if (!inherited && row.at >= range.from && row.at <= range.to) {
        calls.push({ ...row, session })
      }
    }
  }
  return calls
}
