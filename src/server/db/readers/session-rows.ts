import type { Database } from "bun:sqlite"
import { COUNTED_FROM, COUNTED_WHERE, tokenCount, toolCallsSql } from "../usage-sql.ts"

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
export function readSessionRows(
  db: Database,
  ids: string[],
  window?: { from: number; to: number },
): RawRow[] {
  const span = window ? "AND m.time_created >= ? AND m.time_created < ?" : ""
  const params = window ? [window.from, window.to] : []
  return db
    .query(
      `SELECT m.session_id AS session, m.type AS type, m.time_created AS time,
        json_extract(m.data, '$.time.completed') AS done,
        json_extract(m.data, '$.model.providerID') AS provider,
        json_extract(m.data, '$.model.id') AS model, json_extract(m.data, '$.cost') AS cost,
        ${tokenCount("$.tokens.input")} AS input, ${tokenCount("$.tokens.output")} AS output,
        ${tokenCount("$.tokens.reasoning")} AS reasoning,
        ${tokenCount("$.tokens.cache.read")} AS cacheRead,
        ${tokenCount("$.tokens.cache.write")} AS cacheWrite
      FROM ${COUNTED_FROM}
      WHERE m.session_id IN (${marksOf(ids)}) AND ${COUNTED_WHERE}
        AND json_extract(m.data, '$.tokens') IS NOT NULL ${span}
      ORDER BY m.time_created`,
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
      `SELECT count(*) AS n FROM ${COUNTED_FROM}
      WHERE m.session_id IN (${marksOf(ids)}) AND ${COUNTED_WHERE} AND m.type = 'compaction'
        AND json_extract(m.data, '$.tokens') IS NOT NULL
        AND coalesce(json_extract(m.data, '$.model.providerID'), '') <> ''
        AND coalesce(json_extract(m.data, '$.model.id'), '') <> ''`,
    )
    .get(...ids) as { n: number }
  return row.n
}
