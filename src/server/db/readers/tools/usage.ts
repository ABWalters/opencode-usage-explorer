import type { Database } from "bun:sqlite"
import type { Usage } from "../../../../model/tools/build.ts"

/**
 * Each session's exact usage, from its own assistant and compaction messages with tokens and a
 * model, as the session summary counts them: tokens of all five kinds, cost, and wall time from the
 * session's start to its last message's end. One grouped query, no per-part rows. `created` maps a
 * session to its creation time (ms, 0 when unknown).
 */
export function readUsage(
  db: Database,
  ids: string[],
  created: Map<string, number>,
): Map<string, Usage> {
  const marks = ids.map(() => "?").join(",")
  const rows = db
    .query(
      `SELECT session_id AS session,
        sum(coalesce(json_extract(data, '$.tokens.input'), 0)
          + coalesce(json_extract(data, '$.tokens.output'), 0)
          + coalesce(json_extract(data, '$.tokens.reasoning'), 0)
          + coalesce(json_extract(data, '$.tokens.cache.read'), 0)
          + coalesce(json_extract(data, '$.tokens.cache.write'), 0)) AS tokens,
        sum(coalesce(json_extract(data, '$.cost'), 0)) AS cost,
        max(max(time_created, coalesce(json_extract(data, '$.time.completed'), 0))) AS ended
      FROM session_message
      WHERE session_id IN (${marks}) AND type IN ('assistant', 'compaction')
        AND json_extract(data, '$.tokens') IS NOT NULL
        AND coalesce(json_extract(data, '$.model.providerID'), '') <> ''
        AND coalesce(json_extract(data, '$.model.id'), '') <> ''
      GROUP BY session_id`,
    )
    .all(...ids) as { session: string; tokens: number; cost: number; ended: number }[]
  return new Map(
    rows.map((r) => [
      r.session,
      {
        tokens: r.tokens,
        cost: r.cost,
        wall: Math.max(0, r.ended - (created.get(r.session) ?? 0)),
      },
    ]),
  )
}

/**
 * A cheap fingerprint of the tree's messages: how many there are and the latest creation and
 * update times. It reads the message index, never the JSON, so a cache can check it on every call.
 */
export function readStamp(db: Database, ids: string[]): string {
  const marks = ids.map(() => "?").join(",")
  const row = db
    .query(
      `SELECT count(*) AS n, max(time_created) AS created, max(time_updated) AS updated
      FROM session_message WHERE session_id IN (${marks})`,
    )
    .get(...ids) as { n: number; created: number | null; updated: number | null }
  return `${ids.length}:${row.n}:${row.created ?? 0}:${row.updated ?? 0}`
}
