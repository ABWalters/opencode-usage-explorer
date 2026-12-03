import type { Database } from "bun:sqlite"
import { toolCallsSql } from "./tools/calls-sql.ts"

/** One assistant or compaction message as stored, usage pulled out of its JSON. */
export type RawRow = {
  session: string
  type: string
  time: number
  done: number | null
  provider: string | null
  model: string | null
  cost: number | null
  input: number | null
  output: number | null
  reasoning: number | null
  cacheRead: number | null
  cacheWrite: number | null
}

const marksOf = (ids: string[]) => ids.map(() => "?").join(",")

/**
 * The tree's messages that carry usage, in time order. With `window`, only those that started in
 * [from, to): the index on (session, time) keeps that read to the window.
 */
export function readRawRows(
  db: Database,
  ids: string[],
  window?: { from: number; to: number },
): RawRow[] {
  const span = window ? "AND time_created >= ? AND time_created < ?" : ""
  const params = window ? [window.from, window.to] : []
  return db
    .query(
      `SELECT session_id AS session, type, time_created AS time, json_extract(data, '$.time.completed') AS done,
        json_extract(data, '$.model.providerID') AS provider, json_extract(data, '$.model.id') AS model,
        json_extract(data, '$.cost') AS cost, json_extract(data, '$.tokens.input') AS input, json_extract(data, '$.tokens.output') AS output,
        json_extract(data, '$.tokens.reasoning') AS reasoning, json_extract(data, '$.tokens.cache.read') AS cacheRead,
        json_extract(data, '$.tokens.cache.write') AS cacheWrite
      FROM session_message
      WHERE session_id IN (${marksOf(ids)}) AND type IN ('assistant', 'compaction') AND json_extract(data, '$.tokens') IS NOT NULL
        ${span}
      ORDER BY time_created`,
    )
    .all(...ids, ...params) as RawRow[]
}

/**
 * Tool calls by name across the whole tree. The `instr` test skips messages with no tool part before
 * their content is parsed; it can only drop messages that cannot match.
 */
export function readToolCounts(db: Database, ids: string[]): Record<string, number> {
  const tools: Record<string, number> = {}
  const marks = marksOf(ids)
  const rows = db
    .query(
      `SELECT json_extract(t.value, '$.name') AS name, count(*) AS n
      FROM (${toolCallsSql(marks)}) t
      WHERE json_extract(t.value, '$.type') = 'tool'
      GROUP BY 1`,
    )
    .all(...ids, ...ids) as Array<{ name: string | null; n: number }>
  for (const r of rows) if (r.name) tools[r.name] = r.n
  return tools
}

/** Compactions across the whole tree, counted as the rows are: with usage and a model. */
export function readCompactions(db: Database, ids: string[]): number {
  const row = db
    .query(
      `SELECT count(*) AS n FROM session_message
      WHERE session_id IN (${marksOf(ids)}) AND type = 'compaction' AND json_extract(data, '$.tokens') IS NOT NULL
        AND coalesce(json_extract(data, '$.model.providerID'), '') <> ''
        AND coalesce(json_extract(data, '$.model.id'), '') <> ''`,
    )
    .get(...ids) as { n: number }
  return row.n
}
