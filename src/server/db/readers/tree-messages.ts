import type { Database } from "bun:sqlite"
import type { TreeMessage } from "../../../model/turns.ts"
import { readInBatches } from "./session-batches.ts"

/**
 * The messages of the given sessions that turns are built from, in each session's order, read
 * live: user, assistant, compaction, idle and synthetic messages. Only the type, position, time,
 * first-token time and a notice's source are read, never the text. A fork's messages dated before
 * the fork began are its parent's copies and are left out.
 */
export function readTreeMessages(db: Database, ids: Array<string>): Array<TreeMessage> {
  return readInBatches(db, ids, ({ ids: batch, marks, forks }) => {
    const rows = db
      .query(
        `SELECT m.session_id AS session, m.id AS message, m.type AS type, m.seq AS seq,
          m.time_created AS at, json_extract(m.data, '$.time.firstToken') AS firstToken,
          json_extract(m.data, '$.metadata.source') AS source
        FROM session_message m
        WHERE m.session_id IN (${marks})
          AND m.type IN ('user', 'assistant', 'compaction', 'idle', 'synthetic')
        ORDER BY m.session_id, m.seq`,
      )
      .all(...batch) as Array<{
      session: string
      message: string
      type: TreeMessage["type"]
      seq: number
      at: number
      firstToken: number | null
      source: string | null
    }>
    return rows
      .filter((row) => {
        const forkedAt = forks.get(row.session)
        return forkedAt === undefined || row.at >= forkedAt
      })
      .map((row) => ({ ...row, firstToken: row.firstToken ?? null, source: row.source ?? null }))
  })
}
