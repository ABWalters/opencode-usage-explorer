import type { Database } from "bun:sqlite"
import { QUARTER, USAGE } from "../db/usage-sql.ts"
import type { Span } from "./window.ts"

/** Usage of one model in one quarter. `model` is "provider/id". */
export type QuarterRow = {
  q: number
  model: string
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
}

/** One session's usage with one model, in some range. `first`/`last` are message times, ms. */
export type SessionModelRow = {
  sid: string
  model: string
  tokens: number
  cost: number
  first: number
  last: number
}

const SUMS = `sum(input) AS input, sum(output) AS output, sum(reasoning) AS reasoning,
  sum(cacheRead) AS cacheRead, sum(cacheWrite) AS cacheWrite, sum(cost) AS cost`

/** The rolled quarters [a, b) from the rollup. */
export function rolledQuarters(db: Database, [a, b]: Span): QuarterRow[] {
  return db
    .query(`SELECT q, model, ${SUMS} FROM usage WHERE q >= ? AND q < ? GROUP BY q, model`)
    .all(a / QUARTER, b / QUARTER) as QuarterRow[]
}

/** The live spans, read from the source, per quarter and model. */
export function liveQuarters(src: Database, spans: Span[]): QuarterRow[] {
  const sql = `${USAGE} SELECT t / ${QUARTER} AS q, p || '/' || id AS model, ${SUMS}
    FROM m WHERE p IS NOT NULL AND id IS NOT NULL GROUP BY 1, 2`
  return spans.flatMap(([a, b]) => src.query(sql).all(a, b - 1) as QuarterRow[])
}

const TOKENS = "sum(input + output + reasoning + cacheRead + cacheWrite)"

/** The rolled quarters [a, b) per session and model. */
export function rolledSessions(db: Database, [a, b]: Span): SessionModelRow[] {
  return db
    .query(
      `SELECT sid, model, ${TOKENS} AS tokens, sum(cost) AS cost, min(first) AS first,
        max(last) AS last FROM usage WHERE q >= ? AND q < ? GROUP BY sid, model`,
    )
    .all(a / QUARTER, b / QUARTER) as SessionModelRow[]
}

/** The live spans per session and model, read from the source. */
export function liveSessions(src: Database, spans: Span[]): SessionModelRow[] {
  const sql = `${USAGE} SELECT s AS sid, p || '/' || id AS model, ${TOKENS} AS tokens,
    sum(cost) AS cost, min(t) AS first, max(t) AS last
    FROM m WHERE p IS NOT NULL AND id IS NOT NULL GROUP BY 1, 2`
  return spans.flatMap(([a, b]) => src.query(sql).all(a, b - 1) as SessionModelRow[])
}
