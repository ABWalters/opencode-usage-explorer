import type { Database } from "bun:sqlite"
import { QUARTER, USAGE } from "../db/usage-sql.ts"
import type { QuarterPrint, StoredRow } from "./store.ts"
import { MINUTE_MS, quarterDown } from "./window.ts"

const SIG_MOD = 1_048_573

/**
 * Reads from OpenCode's database. `session_message_time_created_idx` covers the fingerprint and the
 * floor, so they never touch message JSON; only `readChunk` parses it.
 */

/**
 * The fingerprint of every message (any type) with `time_created` in [a, b), per quarter: the count,
 * and the sum of the times modulo a prime. Both are additive over quarters, and a deleted, added or
 * swapped message moves its quarter's print. Index-only: it never touches message JSON.
 */
export function fingerprintByQuarter(src: Database, a: number, b: number): QuarterPrint[] {
  return src
    .query(
      `SELECT time_created / ${QUARTER} AS q, count(*) AS n, sum(time_created % ${SIG_MOD}) AS sig
       FROM session_message WHERE time_created >= ? AND time_created < ?
       GROUP BY q ORDER BY q`,
    )
    .all(a, b - 1) as QuarterPrint[]
}

/** The oldest quarter with any message, or undefined on an empty database. */
export function floorOf(src: Database): number | undefined {
  const row = src.query("SELECT min(time_created) AS t FROM session_message").get() as {
    t: number | null
  }
  return row.t === null ? undefined : quarterDown(row.t)
}

/** The messages per minute in [a, b), oldest first. Index-only. */
function countByMinute(src: Database, a: number, b: number): Array<{ m: number; n: number }> {
  return src
    .query(
      `SELECT time_created / ${MINUTE_MS} AS m, count(*) AS n FROM session_message
       WHERE time_created >= ? AND time_created < ? GROUP BY m ORDER BY m`,
    )
    .all(a, b - 1) as Array<{ m: number; n: number }>
}

/**
 * Where the back chunk ending at `hi` starts: the newest run of whole minutes, at most `size` ms long
 * (and not older than `floor`), that holds at most `rows` messages. The run keeps at least one minute,
 * so a dense minute still makes progress. Index-only: it never reads message JSON.
 */
export function backStart(
  src: Database,
  floor: number,
  hi: number,
  size: number,
  rows: number,
): number {
  const windowStart = Math.max(hi - size, floor)
  const runs = countByMinute(src, windowStart, hi)
  let n = 0
  for (let i = runs.length - 1; i >= 0; i--) {
    const p = runs[i] as { m: number; n: number }
    if (n > 0 && n + p.n > rows) return (p.m + 1) * MINUTE_MS
    n += p.n
  }
  return windowStart
}

/**
 * Where the forward chunk starting at `from` ends: at most `end`, and at most `rows` messages from the
 * oldest minute on (at least one minute). Index-only.
 */
export function forwardEnd(src: Database, from: number, end: number, rows: number): number {
  let n = 0
  for (const p of countByMinute(src, from, end)) {
    if (n > 0 && n + p.n > rows) return p.m * MINUTE_MS
    n += p.n
  }
  return end
}

/** The usage rows of messages with `time_created` in [a, b), grouped per quarter, session and model. */
export function readChunk(src: Database, a: number, b: number): StoredRow[] {
  return src
    .query(
      `${USAGE} SELECT t / ${QUARTER} AS q, s AS sid, p || '/' || id AS model,
        sum(input) AS input, sum(output) AS output, sum(reasoning) AS reasoning,
        sum(cacheRead) AS cacheRead, sum(cacheWrite) AS cacheWrite, sum(cost) AS cost,
        min(t) AS first, max(t) AS last
      FROM m WHERE p IS NOT NULL AND id IS NOT NULL GROUP BY 1, 2, 3`,
    )
    .all(a, b - 1) as StoredRow[]
}
