/** The SQL the readers share, and the constants its time windows use. */

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const QUARTER = 900_000
/** How far back the heatmap can look. */
export const LOOKBACK_MS = 400 * DAY

/**
 * One row per assistant or compaction message with its usage pulled out of the JSON.
 * MATERIALIZED is load-bearing: without it SQLite re-parses each message's JSON for every column a
 * later GROUP BY touches, which is about 5x slower.
 */
export const USAGE = `WITH m AS MATERIALIZED (
  SELECT session_id AS s, time_created AS t,
    json_extract(data, '$.model.providerID') AS p, json_extract(data, '$.model.id') AS id,
    coalesce(json_extract(data, '$.cost'), 0) AS cost,
    coalesce(json_extract(data, '$.tokens.input'), 0) AS input,
    coalesce(json_extract(data, '$.tokens.output'), 0) AS output,
    coalesce(json_extract(data, '$.tokens.reasoning'), 0) AS reasoning,
    coalesce(json_extract(data, '$.tokens.cache.read'), 0) AS cacheRead,
    coalesce(json_extract(data, '$.tokens.cache.write'), 0) AS cacheWrite
  FROM session_message
  WHERE type IN ('assistant', 'compaction') AND time_created >= ? AND time_created <= ?
    AND json_extract(data, '$.tokens') IS NOT NULL)`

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
