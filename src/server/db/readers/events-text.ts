import type { Database } from "bun:sqlite"
import type { EventText } from "../../../model/events.ts"
import { redactSecrets } from "../../../model/tools/redact.ts"
import { forkStarts } from "./tool-time.ts"

/** Sessions read per query, which keeps each IN list well under SQLite's parameter limit. */
const BATCH = 400

/** The text read in SQL, per part: `max` characters, or the whole text when `max` is null. */
const cutOf = (expr: string, max: number | null) =>
  max === null ? expr : `substr(${expr}, 1, ${max})`

/**
 * The user and assistant text of the given sessions in the range (ms), masked and cut to `max`
 * characters per part (null reads it whole). A user message keeps its text in `$.text`; an
 * assistant reply keeps it in its content parts, and some messages also have text parts, which are
 * read when the message has no text of its own. Copies a fork inherited from its parent are left
 * out, as the tool reader leaves them out. Read live and never stored.
 */
export function readEventTexts(
  db: Database,
  ids: Array<string>,
  range: { from: number; to: number },
  max: number | null = 4000,
): Array<EventText> {
  const texts: Array<EventText> = []
  for (let start = 0; start < ids.length; start += BATCH) {
    const batch = ids.slice(start, start + BATCH)
    const marks = batch.map(() => "?").join(",")
    const forks = forkStarts(db, batch)
    const rows = db
      .query(
        `SELECT session, message, role, at, agent, finish, text, total, ordinal FROM (
          SELECT m.session_id AS session, m.id AS message, m.type AS role, m.time_created AS at,
            coalesce(json_extract(m.data, '$.agent'), '') AS agent,
            coalesce(json_extract(m.data, '$.finish'), '') AS finish,
            ${cutOf("json_extract(j.value, '$.text')", max)} AS text,
            length(json_extract(j.value, '$.text')) AS total, 0 AS ordinal
          FROM session_message m, json_each(m.data, '$.content') j
          WHERE m.session_id IN (${marks}) AND m.type = 'assistant'
            AND json_extract(j.value, '$.type') = 'text'
            AND m.time_created >= ? AND m.time_created <= ?
          UNION ALL
          SELECT m.session_id, m.id, m.type, m.time_created,
            coalesce(json_extract(m.data, '$.agent'), ''),
            coalesce(json_extract(m.data, '$.finish'), ''),
            ${cutOf("json_extract(m.data, '$.text')", max)},
            length(json_extract(m.data, '$.text')), 0
          FROM session_message m
          WHERE m.session_id IN (${marks}) AND m.type = 'user'
            AND json_type(m.data, '$.text') = 'text'
            AND m.time_created >= ? AND m.time_created <= ?
          UNION ALL
          SELECT m.session_id, m.id, m.type, m.time_created,
            coalesce(json_extract(m.data, '$.agent'), ''),
            coalesce(json_extract(m.data, '$.finish'), ''),
            ${cutOf("json_extract(p.data, '$.text')", max)},
            length(json_extract(p.data, '$.text')), 1
          FROM session_part p JOIN session_message m ON m.id = p.message_id
          WHERE m.session_id IN (${marks}) AND m.type IN ('user', 'assistant') AND p.type = 'text'
            AND NOT (m.type = 'user' AND json_type(m.data, '$.text') = 'text')
            AND m.time_created >= ? AND m.time_created <= ?
        ) ORDER BY at, message, ordinal`,
      )
      .all(
        ...batch,
        range.from,
        range.to,
        ...batch,
        range.from,
        range.to,
        ...batch,
        range.from,
        range.to,
      ) as Array<RawText>
    const kept = rows.filter((row) => {
      const forkedAt = forks.get(row.session)
      return forkedAt === undefined || row.at >= forkedAt
    })
    texts.push(...joinMessages(kept))
  }
  return texts
}

type RawText = {
  session: string
  message: string
  role: "user" | "assistant"
  at: number
  agent: string
  finish: string
  text: string | null
  total: number | null
  ordinal: number
}

/** Joins the text parts of each message, in the order the query gave them, masking the result. */
function joinMessages(rows: Array<RawText>): Array<EventText> {
  const byMessage = new Map<string, EventText>()
  for (const row of rows) {
    const part = row.text ?? ""
    const total = row.total ?? 0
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
        chars: total,
      })
    } else if (total === 0) {
      // An empty part adds nothing, not even a line break.
    } else if (existing.chars === 0) {
      existing.text = part
      existing.chars = total
    } else {
      existing.text = `${existing.text}\n${part}`
      existing.chars += 1 + total
    }
  }
  return [...byMessage.values()].map((text) => ({ ...text, text: redactSecrets(text.text) }))
}
