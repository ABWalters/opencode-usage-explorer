import type { Database } from "bun:sqlite"
import { COUNTED_FROM, COUNTED_WHERE, tokenCount } from "../usage-sql.ts"

/**
 * What the CLI store reads from OpenCode. Plain reads for the store's own refresh and cache
 * queries; the counting rule is `COUNTED_WHERE`, shared with the plugin's reads. Nothing here
 * reads message text, tool input or output, titles, or command text (titles come from
 * `readTitles` only when a command prints them).
 */

/** A session and its fingerprint: the counts and latest times that change when its content does. */
export type SourceSession = {
  id: string
  parentId: string | null
  /** The project's worktree path, or null when the project row is missing. */
  project: string | null
  /** The directory the session ran in. Its temp status is decided when the store loads it. */
  directory: string
  forked: number
  created: number
  fpMessages: number
  fpMaxSeq: number | null
  fpMessageUpdated: number | null
  fpParts: number
  fpPartUpdated: number | null
}

export function readSourceSessions(db: Database): Array<SourceSession> {
  return db
    .query(
      `SELECT s.id AS id, s.parent_id AS parentId, pr.worktree AS project,
        coalesce(s.directory, '') AS directory,
        (s.fork_session_id IS NOT NULL) AS forked,
        s.time_created AS created,
        (SELECT count(*) FROM session_message m WHERE m.session_id = s.id) AS fpMessages,
        (SELECT max(seq) FROM session_message m WHERE m.session_id = s.id) AS fpMaxSeq,
        (SELECT max(time_updated) FROM session_message m WHERE m.session_id = s.id) AS fpMessageUpdated,
        (SELECT count(*) FROM session_part p WHERE p.session_id = s.id) AS fpParts,
        (SELECT max(time_updated) FROM session_part p WHERE p.session_id = s.id) AS fpPartUpdated
      FROM session_v2 s LEFT JOIN project pr ON pr.id = s.project_id`,
    )
    .all() as Array<SourceSession>
}

/**
 * One message the store keeps for a session, in sequence order. Assistant rows are requests; a
 * `notice` marks the other rows that matter to the cache rule. `counted` is `COUNTED_WHERE`
 * evaluated on the row, so fork copies read 0.
 */
export type SourceRow = {
  seq: number
  messageId: string
  type: string
  created: number
  started: number
  /** When the message completed, or its creation time when it never recorded a completion. */
  ended: number
  provider: string | null
  model: string | null
  variant: string
  agent: string
  finish: string
  hasTokens: number
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
  counted: number
  /** 1 when the message is a copy a fork wrote from its parent (dated before the fork began). */
  copied: number
  notice: string | null
}

/**
 * The notice a non-request message gives, or null. A shell result is a background task; a
 * subagent result comes back from a child session. Instruction notices come from `system` rows.
 */
const NOTICE = `CASE m.type
  WHEN 'compaction' THEN 'compaction'
  WHEN 'model-switched' THEN 'model'
  WHEN 'user' THEN 'user'
  WHEN 'system' THEN CASE json_extract(m.data, '$.metadata.notice')
    WHEN 'instructions' THEN 'instructions' END
  WHEN 'synthetic' THEN CASE json_extract(m.data, '$.metadata.source')
    WHEN 'subagent' THEN 'subagent'
    WHEN 'shell' THEN 'background' END
END`

export function readSessionRows(db: Database, sessionId: string): Array<SourceRow> {
  return db
    .query(
      `SELECT m.seq AS seq, m.id AS messageId, m.type AS type, m.time_created AS created,
        coalesce(json_extract(m.data, '$.time.created'), m.time_created) AS started,
        coalesce(json_extract(m.data, '$.time.completed'), m.time_created) AS ended,
        json_extract(m.data, '$.model.providerID') AS provider,
        json_extract(m.data, '$.model.id') AS model,
        coalesce(json_extract(m.data, '$.model.variant'), '') AS variant,
        coalesce(json_extract(m.data, '$.agent'), '') AS agent,
        coalesce(json_extract(m.data, '$.finish'), '') AS finish,
        json_extract(m.data, '$.tokens') IS NOT NULL AS hasTokens,
        ${tokenCount("$.tokens.input")} AS input,
        ${tokenCount("$.tokens.output")} AS output,
        ${tokenCount("$.tokens.reasoning")} AS reasoning,
        ${tokenCount("$.tokens.cache.read")} AS cacheRead,
        ${tokenCount("$.tokens.cache.write")} AS cacheWrite,
        coalesce(json_extract(m.data, '$.cost'), 0) AS cost,
        (${COUNTED_WHERE}) AS counted,
        coalesce(sv.fork_session_id IS NOT NULL AND m.time_created < sv.time_created, 0) AS copied,
        ${NOTICE} AS notice
      FROM ${COUNTED_FROM}
      WHERE m.session_id = ?
        AND m.type IN ('assistant', 'compaction', 'model-switched', 'user', 'system', 'synthetic')
      ORDER BY m.seq`,
    )
    .all(sessionId) as Array<SourceRow>
}

/** Titles of the given sessions, read when a command prints them. Missing ids are absent. */
export function readTitles(db: Database, ids: Array<string>): Map<string, string> {
  if (ids.length === 0) {
    return new Map()
  }
  const marks = ids.map(() => "?").join(",")
  const rows = db
    .query(`SELECT id, title FROM session_v2 WHERE id IN (${marks})`)
    .all(...ids) as Array<{ id: string; title: string | null }>
  return new Map(rows.map((row) => [row.id, row.title ?? ""]))
}
