import type { Database } from "bun:sqlite"
import type { EventText } from "../../../model/events.ts"
import { redactSecrets } from "../../../model/tools/redact.ts"

/** The text of a message is read up to this many characters; a longer message is cut here. */
const TEXT_SQL_MAX = 4000

/** Sessions read per query, which keeps each IN list well under SQLite's parameter limit. */
const BATCH = 400

/**
 * The user and assistant text of the given sessions in the range (ms): each message's text parts,
 * joined in order, masked and cut here. Read live and never stored. Text is read from the message
 * itself and from its parts, as the tool reader reads calls from both.
 */
export function readEventTexts(
  db: Database,
  ids: Array<string>,
  range: { from: number; to: number },
): Array<EventText> {
  const texts: Array<EventText> = []
  for (let start = 0; start < ids.length; start += BATCH) {
    const batch = ids.slice(start, start + BATCH)
    const marks = batch.map(() => "?").join(",")
    const rows = db
      .query(
        `SELECT session, message, role, at, agent, finish, text, ordinal FROM (
          SELECT m.session_id AS session, m.id AS message, m.type AS role, m.time_created AS at,
            coalesce(json_extract(m.data, '$.agent'), '') AS agent,
            coalesce(json_extract(m.data, '$.finish'), '') AS finish,
            substr(json_extract(j.value, '$.text'), 1, ${TEXT_SQL_MAX}) AS text, 0 AS ordinal
          FROM session_message m, json_each(m.data, '$.content') j
          WHERE m.session_id IN (${marks}) AND m.type IN ('user', 'assistant')
            AND json_extract(j.value, '$.type') = 'text'
            AND m.time_created >= ? AND m.time_created <= ?
          UNION ALL
          SELECT m.session_id, m.id, m.type, m.time_created,
            coalesce(json_extract(m.data, '$.agent'), ''),
            coalesce(json_extract(m.data, '$.finish'), ''),
            substr(json_extract(p.data, '$.text'), 1, ${TEXT_SQL_MAX}), 1
          FROM session_part p JOIN session_message m ON m.id = p.message_id
          WHERE m.session_id IN (${marks}) AND m.type IN ('user', 'assistant') AND p.type = 'text'
            AND m.time_created >= ? AND m.time_created <= ?
        ) ORDER BY at, message, ordinal`,
      )
      .all(...batch, range.from, range.to, ...batch, range.from, range.to) as Array<{
      session: string
      message: string
      role: "user" | "assistant"
      at: number
      agent: string
      finish: string
      text: string | null
      ordinal: number
    }>
    texts.push(...joinMessages(rows))
  }
  return texts
}

/** Joins the text parts of each message, in the order the query gave them, masking the result. */
function joinMessages(
  rows: Array<{
    session: string
    message: string
    role: "user" | "assistant"
    at: number
    agent: string
    finish: string
    text: string | null
  }>,
): Array<EventText> {
  const byMessage = new Map<string, EventText>()
  for (const row of rows) {
    const part = row.text ?? ""
    const existing = byMessage.get(row.message)
    if (existing === undefined) {
      byMessage.set(row.message, {
        session: row.session,
        message: row.message,
        role: row.role,
        at: row.at,
        agent: row.agent,
        finish: row.finish,
        text: part,
      })
    } else {
      existing.text = existing.text === "" ? part : `${existing.text}\n${part}`
    }
  }
  return [...byMessage.values()].map((text) => ({ ...text, text: redactSecrets(text.text) }))
}
