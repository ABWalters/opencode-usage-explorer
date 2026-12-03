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
