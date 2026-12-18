import type { Database } from "bun:sqlite"
import { QUARTER } from "../../../shared/time.ts"
import { rangeParams, USAGE } from "../usage-sql.ts"
import type { Range } from "../usage-sql.ts"
import { readMeta } from "./meta.ts"
import type { SessionMeta } from "./meta.ts"

/**
 * One session's usage with one model in one quarter hour, in some range. `q` counts quarter hours
 * from the epoch; `first`/`last` are message times, ms.
 */
type SessionQuarterRow = {
  sid: string
  model: string
  q: number
  tokens: number
  cost: number
  first: number
  last: number
}

export type SessionUsage = { rows: Array<SessionQuarterRow>; meta: Array<SessionMeta> }

/**
 * The usage in `range` per session, model and quarter hour, with the session list. One grouped
 * statement; the quarter keeps every local day exact (no quarter hour straddles midnight), so the
 * caller buckets days in the viewer's zone. The list is read live on every call, so the main
 * thread can follow a session to its root without a cached map.
 */
export function readSessionUsage(db: Database, range: Range): SessionUsage {
  const rows = db
    .query(
      `${USAGE} SELECT s AS sid, p || '/' || id AS model, t / ${QUARTER} AS q,
        sum(input + output + reasoning + cacheRead + cacheWrite) AS tokens, sum(cost) AS cost,
        min(t) AS first, max(t) AS last
      FROM m WHERE p IS NOT NULL AND id IS NOT NULL GROUP BY 1, 2, 3`,
    )
    .all(...rangeParams(range)) as Array<SessionQuarterRow>
  return { rows, meta: readMeta(db) }
}
