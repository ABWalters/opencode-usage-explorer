import type { Database } from "bun:sqlite"
import { COUNTED_FROM, COUNTED_WHERE, tokenCount } from "../../usage-sql.ts"
import type { WallSpend } from "../../../../model/tools/build.ts"

/**
 * Each session's exact usage, from its own assistant messages with tokens and a
 * model, as the session summary counts them: tokens of all five kinds, cost, and wall time from the
 * session's start to its last message's end. One grouped query, no per-part rows. `created` maps a
 * session to its creation time (ms, 0 when unknown).
 */
export function readUsage(
  db: Database,
  ids: Array<string>,
  created: Map<string, number>,
): Map<string, WallSpend> {
  const marks = ids.map(() => "?").join(",")
  const rows = db
    .query(
      `SELECT m.session_id AS session,
        sum(${tokenCount("$.tokens.input")} + ${tokenCount("$.tokens.output")}
          + ${tokenCount("$.tokens.reasoning")} + ${tokenCount("$.tokens.cache.read")}
          + ${tokenCount("$.tokens.cache.write")}) AS tokens,
        sum(coalesce(json_extract(m.data, '$.cost'), 0)) AS cost,
        max(max(m.time_created, coalesce(json_extract(m.data, '$.time.completed'), 0))) AS ended
      FROM ${COUNTED_FROM}
      WHERE m.session_id IN (${marks}) AND ${COUNTED_WHERE}
        AND json_extract(m.data, '$.tokens') IS NOT NULL
        AND coalesce(json_extract(m.data, '$.model.providerID'), '') <> ''
        AND coalesce(json_extract(m.data, '$.model.id'), '') <> ''
      GROUP BY m.session_id`,
    )
    .all(...ids) as Array<{ session: string; tokens: number; cost: number; ended: number }>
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
export function readStamp(db: Database, ids: Array<string>): string {
  const marks = ids.map(() => "?").join(",")
  const row = db
    .query(
      `SELECT count(*) AS n, max(time_created) AS created, max(time_updated) AS updated
      FROM session_message WHERE session_id IN (${marks})`,
    )
    .get(...ids) as { n: number; created: number | null; updated: number | null }
  return `${ids.length}:${row.n}:${row.created ?? 0}:${row.updated ?? 0}`
}

/**
 * The provider of each session's model, from its counted messages: the one most of them used. A
 * session with no counted message has no entry. Uses the same filter as `readUsage`.
 */
export function readProviders(db: Database, ids: Array<string>): Map<string, string> {
  const marks = ids.map(() => "?").join(",")
  const rows = db
    .query(
      `SELECT m.session_id AS session, json_extract(m.data, '$.model.providerID') AS provider,
        count(*) AS n
      FROM ${COUNTED_FROM}
      WHERE m.session_id IN (${marks}) AND ${COUNTED_WHERE}
        AND json_extract(m.data, '$.tokens') IS NOT NULL
        AND coalesce(json_extract(m.data, '$.model.providerID'), '') <> ''
        AND coalesce(json_extract(m.data, '$.model.id'), '') <> ''
      GROUP BY m.session_id, provider
      ORDER BY m.session_id, n DESC`,
    )
    .all(...ids) as Array<{ session: string; provider: string; n: number }>
  const out = new Map<string, string>()
  for (const r of rows) {
    if (!out.has(r.session)) {
      out.set(r.session, r.provider)
    }
  }
  return out
}
