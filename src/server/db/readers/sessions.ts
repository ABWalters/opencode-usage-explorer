import type { Database } from "bun:sqlite"
import { rangeParams, USAGE } from "../usage-sql.ts"
import type { Range } from "../usage-sql.ts"
import { readMeta } from "./meta.ts"
import type { SessionMeta } from "./meta.ts"

/** One session's usage with one model, in some range. `first`/`last` are message times, ms. */
type SessionModelRow = {
  sid: string
  model: string
  tokens: number
  cost: number
  first: number
  last: number
}

export type SessionUsage = { rows: Array<SessionModelRow>; meta: Array<SessionMeta> }

/**
 * The usage in `range` per session and model, with the session list. The list is read live on
 * every call, so the main thread can follow a session to its root without a cached map.
 */
export function readSessionUsage(db: Database, range: Range): SessionUsage {
  const rows = db
    .query(
      `${USAGE} SELECT s AS sid, p || '/' || id AS model,
        sum(input + output + reasoning + cacheRead + cacheWrite) AS tokens, sum(cost) AS cost,
        min(t) AS first, max(t) AS last
      FROM m WHERE p IS NOT NULL AND id IS NOT NULL GROUP BY 1, 2`,
    )
    .all(...rangeParams(range)) as Array<SessionModelRow>
  return { rows, meta: readMeta(db) }
}
