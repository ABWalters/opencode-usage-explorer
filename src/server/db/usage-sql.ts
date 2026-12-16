/** The SQL the readers share, and the constants its time windows use. */

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const QUARTER = 900_000
/** How far back the heatmap can look. */
export const LOOKBACK_MS = 400 * DAY

/**
 * The messages that count as usage: assistant and compaction messages, once each. A fork copies
 * earlier messages into its own session, dated before the session started; those copies do not
 * count (OpenCode's own rule). `FROM` names the message `m` and its session `sv`.
 */
export const COUNTED_FROM = "session_message m LEFT JOIN session_v2 sv ON sv.id = m.session_id"
export const COUNTED_WHERE = `m.type IN ('assistant', 'compaction')
    AND (sv.fork_session_id IS NULL OR m.time_created >= sv.time_created)`

/** A token count from the message JSON: absent is zero, and a negative count is zero. */
export const tokenCount = (path: string) => `max(0, coalesce(json_extract(m.data, '${path}'), 0))`

/**
 * One row per counted message with its usage pulled out of the JSON.
 * MATERIALIZED is load-bearing: without it SQLite re-parses each message's JSON for every column a
 * later GROUP BY touches, which is about 5x slower.
 */
export const USAGE = `WITH m AS MATERIALIZED (
  SELECT m.session_id AS s, m.time_created AS t,
    json_extract(m.data, '$.model.providerID') AS p, json_extract(m.data, '$.model.id') AS id,
    coalesce(json_extract(m.data, '$.cost'), 0) AS cost,
    ${tokenCount("$.tokens.input")} AS input,
    ${tokenCount("$.tokens.output")} AS output,
    ${tokenCount("$.tokens.reasoning")} AS reasoning,
    ${tokenCount("$.tokens.cache.read")} AS cacheRead,
    ${tokenCount("$.tokens.cache.write")} AS cacheWrite
  FROM ${COUNTED_FROM}
  WHERE ${COUNTED_WHERE} AND m.time_created >= ? AND m.time_created <= ?
    AND json_extract(m.data, '$.tokens') IS NOT NULL)`

/**
 * Where a tool call is stored. One form keeps an assistant message's calls inline, in
 * `session_message.data` `$.content`. The other keeps them as `session_part` rows
 * (`type = 'tool'`, the same JSON as the inline item). A message uses one form or the other, so the
 * union counts each call once. Yields `session`, `created` (the message time) and `value` (the item).
 *
 * The `IN` list is `marks` and takes the session ids twice: once per branch.
 */
export function toolCallsSql(marks: string): string {
  return `SELECT m.session_id AS session, m.time_created AS created, j.value AS value
    FROM session_message m, json_each(m.data, '$.content') j
    WHERE m.session_id IN (${marks}) AND m.type = 'assistant' AND instr(m.data, '"tool"') > 0
    UNION ALL
    SELECT m.session_id, m.time_created, p.data
    FROM session_part p JOIN session_message m ON m.id = p.message_id
    WHERE m.session_id IN (${marks}) AND m.type = 'assistant' AND p.type = 'tool'`
}
