/** The SQL the readers share, and the constants its time windows use. */

/**
 * The messages that count as usage: assistant messages, once each, as OpenCode's own stats count
 * them. Compaction rows do not count. A fork copies earlier messages into its own session, dated
 * before the session started; those copies do not count either. `FROM` names the message `m` and
 * its session `sv`.
 */
export const COUNTED_FROM = "session_message m LEFT JOIN session_v2 sv ON sv.id = m.session_id"
export const COUNTED_WHERE = `m.type = 'assistant'
    AND (sv.fork_session_id IS NULL OR m.time_created >= sv.time_created)`

/** What a usage read asks for: messages with a time in [from, to] (ms). */
export type Range = { from: number; to: number }

/** The two bound parameters of `USAGE`: whole milliseconds, both ends included. */
export const rangeParams = (r: Range) => [Math.ceil(r.from), Math.floor(r.to)]

/** A token count from the message JSON: absent is zero, and a negative count is zero. */
export const tokenCount = (path: string) => `max(0, coalesce(json_extract(m.data, '${path}'), 0))`

/**
 * The CTE `m`: one row per counted message with usage, pulled out of the JSON, for the messages
 * that `span` (a SQL condition on `m`) selects.
 * MATERIALIZED is load-bearing: without it SQLite re-parses each message's JSON for every column a
 * later GROUP BY touches, which is about 5x slower.
 */
export const usageCte = (span: string) => `WITH m AS MATERIALIZED (
  SELECT m.session_id AS s, m.time_created AS t,
    json_extract(m.data, '$.model.providerID') AS p, json_extract(m.data, '$.model.id') AS id,
    coalesce(json_extract(m.data, '$.agent'), '') AS agent,
    coalesce(json_extract(m.data, '$.cost'), 0) AS cost,
    ${tokenCount("$.tokens.input")} AS input,
    ${tokenCount("$.tokens.output")} AS output,
    ${tokenCount("$.tokens.reasoning")} AS reasoning,
    ${tokenCount("$.tokens.cache.read")} AS cacheRead,
    ${tokenCount("$.tokens.cache.write")} AS cacheWrite
  FROM ${COUNTED_FROM}
  WHERE ${COUNTED_WHERE} AND ${span}
    AND json_extract(m.data, '$.tokens') IS NOT NULL)`

/** The usage CTE for messages with a time in the range (two bound parameters, see `rangeParams`). */
export const USAGE = usageCte("m.time_created >= ? AND m.time_created <= ?")

/**
 * Where a tool call is stored. One form keeps an assistant message's calls inline, in
 * `session_message.data` `$.content`. The other keeps them as `session_part` rows
 * (`type = 'tool'`, the same JSON as the inline item). A message uses one form or the other, so the
 * union counts each call once. Yields `session`, `created` (the message time), `value` (the item) and `agent` (the message's agent).
 *
 * The `IN` list is `marks` and takes the session ids twice: once per branch.
 */
export function toolCallsSql(marks: string): string {
  return `SELECT m.session_id AS session, m.id AS message, m.time_created AS created, j.value AS value,
      json_extract(m.data, '$.agent') AS agent
    FROM session_message m, json_each(m.data, '$.content') j
    WHERE m.session_id IN (${marks}) AND m.type = 'assistant' AND instr(m.data, '"tool"') > 0
    UNION ALL
    SELECT m.session_id, m.id, m.time_created, p.data, json_extract(m.data, '$.agent')
    FROM session_part p JOIN session_message m ON m.id = p.message_id
    WHERE m.session_id IN (${marks}) AND m.type = 'assistant' AND p.type = 'tool'`
}
