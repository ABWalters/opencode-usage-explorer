import type { Database } from "bun:sqlite"
import { QUARTER, USAGE } from "./usage-sql.ts"

/**
 * One 15-minute slice of one session's usage with one model. `model` is "provider/id", `n` the
 * message count and `first`/`last` the times (ms) of its first and last message.
 */
type SliceRow = {
  q: number
  sid: string
  model: string
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
  n: number
  first: number
  last: number
}

/** Messages with `time_created` in [from, to): one row per slice, session and model. */
function readSlices(db: Database, from: number, to: number): SliceRow[] {
  return db
    .query(
      `${USAGE} SELECT t / ${QUARTER} AS q, s AS sid, p || '/' || id AS model,
        sum(input) AS input, sum(output) AS output, sum(reasoning) AS reasoning,
        sum(cacheRead) AS cacheRead, sum(cacheWrite) AS cacheWrite, sum(cost) AS cost,
        count(*) AS n, min(t) AS first, max(t) AS last
      FROM m WHERE p IS NOT NULL AND id IS NOT NULL GROUP BY 1, 2, 3`,
    )
    .all(from, to - 1) as SliceRow[]
}

export type Range = {
  /** Inclusive, ms. */
  from: number
  to: number
}

/** The usage slices of the messages in `range`. */
export async function usageSlices(db: Database, range: Range): Promise<SliceRow[]> {
  return readSlices(db, Math.ceil(range.from), Math.floor(range.to) + 1)
}
