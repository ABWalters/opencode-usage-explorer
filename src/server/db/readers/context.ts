import type { Database } from "bun:sqlite"
import * as z from "zod/mini"
import type { ContextSession, SkillEntry, SkillLoad } from "../../../model/context-report.ts"
import { undecodableError } from "../probe.ts"
import { COUNTED_FROM, COUNTED_WHERE, rangeParams, tokenCount } from "../usage-sql.ts"
import type { Range } from "../usage-sql.ts"

/** The instruction key whose value is the skill list. */
const SKILL_KEY = "core/skill-guidance"

const SkillList = z.array(z.object({ id: z.string(), name: z.string(), description: z.string() }))
const KeyHashes = z.record(z.string(), z.string())

/** The first counted request of each session, by its sequence. Measured prompt size and time. */
const FIRST_REQUEST = `SELECT m.time_created AS at,
  ${tokenCount("$.tokens.input")} + ${tokenCount("$.tokens.cache.read")}
    + ${tokenCount("$.tokens.cache.write")} AS measured
  FROM ${COUNTED_FROM}
  WHERE ${COUNTED_WHERE} AND m.session_id = ?
    AND json_extract(m.data, '$.tokens') IS NOT NULL
    AND coalesce(json_extract(m.data, '$.model.providerID'), '') <> ''
    AND coalesce(json_extract(m.data, '$.model.id'), '') <> ''
  ORDER BY m.seq LIMIT 1`

/** Sessions with a counted request in the range. Each is then checked for its first request. */
const CANDIDATES = `SELECT DISTINCT m.session_id AS id
  FROM ${COUNTED_FROM}
  WHERE ${COUNTED_WHERE} AND m.time_created >= ? AND m.time_created <= ?
    AND json_extract(m.data, '$.tokens') IS NOT NULL`

/**
 * The starting context of every session whose first counted request falls in the range. A session
 * with no instruction record, or no skill list, is kept with a zero skill list and is counted as
 * such by the report. A session whose first request carries no prompt tokens has no measured start
 * and is not kept; `unmeasured` counts those. A fork copies its parent's history, so its first
 * request is not a fresh start; forks are not kept and `forked` counts them.
 */
export function readContextSessions(
  db: Database,
  range: Range,
): { sessions: Array<ContextSession>; unmeasured: number; forked: number } {
  const candidates = db.query(CANDIDATES).all(...rangeParams(range)) as Array<{ id: string }>
  const first = db.query(FIRST_REQUEST)
  const meta = db.query(
    "SELECT parent_id AS parent, agent, directory, fork_session_id AS fork FROM session_v2 WHERE id = ?",
  )
  const userText = db.query(
    `SELECT length(json_extract(data, '$.text')) AS chars FROM session_message
    WHERE session_id = ? AND type = 'user' ORDER BY seq LIMIT 1`,
  )
  const compaction = db.query(
    "SELECT 1 AS hit FROM session_message WHERE session_id = ? AND type = 'compaction' LIMIT 1",
  )
  const record = db.query(
    "SELECT initial_values AS initial FROM instruction_state WHERE session_id = ?",
  )
  const blobs = blobReader(db)

  const sessions: Array<ContextSession> = []
  let unmeasured = 0
  let forked = 0
  for (const { id } of candidates) {
    const request = first.get(id) as { at: number; measured: number } | null
    if (!request || request.at < range.from || request.at > range.to) {
      continue
    }
    const owner = meta.get(id) as {
      parent: string | null
      agent: string | null
      directory: string | null
      fork: string | null
    } | null
    if (owner?.fork) {
      forked++
      continue
    }
    if (request.measured <= 0) {
      unmeasured++
      continue
    }
    const text = userText.get(id) as { chars: number | null } | null
    const row = record.get(id) as { initial: string } | null
    const parts = row ? decodeRecord(row.initial, blobs) : { skills: null, partChars: {} }
    sessions.push({
      id,
      parent: owner?.parent ?? null,
      agent: owner?.agent ?? "",
      directory: owner?.directory ?? "",
      firstAt: request.at,
      measured: request.measured,
      userChars: text?.chars ?? 0,
      compacted: compaction.get(id) !== null,
      record: row !== null,
      skills: parts.skills,
      partChars: parts.partChars,
    })
  }
  return { sessions, unmeasured, forked }
}

/** Each blob's decoded value, read once however many sessions share it. A missing blob is an error. */
function blobReader(db: Database) {
  const cache = new Map<string, unknown>()
  const query = db.query("SELECT value FROM instruction_blob WHERE hash = ?")
  return (hash: string, key: string): unknown => {
    if (!cache.has(hash)) {
      const row = query.get(hash) as { value: string | null } | null
      if (!row || row.value === null) {
        throw undecodableError(`instruction blob for ${key}`)
      }
      cache.set(hash, decodeJson(row.value, `instruction blob for ${key}`))
    }
    return cache.get(hash)
  }
}

function decodeJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw undecodableError(what)
  }
}

/**
 * The skill list and the characters of every other instruction key, from one record. A key's
 * prose is the strings inside its value, so JSON keys and escapes do not count.
 */
function decodeRecord(
  initial: string,
  blobs: (hash: string, key: string) => unknown,
): { skills: Array<SkillEntry> | null; partChars: Record<string, number> } {
  const keys = KeyHashes.safeParse(decodeJson(initial, "instruction record"))
  if (!keys.success) {
    throw undecodableError("instruction record")
  }
  let skills: Array<SkillEntry> | null = null
  const partChars: Record<string, number> = {}
  for (const [key, hash] of Object.entries(keys.data)) {
    const value = blobs(hash, key)
    if (key === SKILL_KEY) {
      const list = SkillList.safeParse(value)
      if (!list.success) {
        throw undecodableError(`skill list (${SKILL_KEY})`)
      }
      skills = list.data
    } else {
      partChars[key] = strings(value).join("\n").length
    }
  }
  return { skills, partChars }
}

/** Every string inside a JSON value, in order: the prose an instruction shows the model. */
function strings(value: unknown): Array<string> {
  if (typeof value === "string") {
    return [value]
  }
  if (Array.isArray(value)) {
    return value.flatMap(strings)
  }
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap(strings)
  }
  return []
}

/** One skill load in the range, with the directory of the session that made it. */
type LoadRow = SkillLoad & { directory: string }

/**
 * Every skill load in the range, from any session: completed `skill` tool calls, in either storage
 * form, and skills the user invoked by name (stored on the user message). Each load follows the
 * counting rule of `COUNTED_WHERE`, so a fork's copied history does not count again. A failed call
 * is not a load. The caller decides which sessions count, such as leaving out temp directories.
 */
export function readSkillLoads(db: Database, range: Range): Array<LoadRow> {
  const [from, to] = rangeParams(range)
  const rows = db
    .query(
      `SELECT skill, invoked, directory FROM (
        SELECT json_extract(p.data, '$.state.input.id') AS skill, 0 AS invoked,
          coalesce(sv.directory, '') AS directory
        FROM session_part p JOIN session_message m ON m.id = p.message_id
          LEFT JOIN session_v2 sv ON sv.id = m.session_id
        WHERE ${COUNTED_WHERE} AND m.time_created >= ? AND m.time_created <= ?
          AND p.type = 'tool' AND json_extract(p.data, '$.name') = 'skill'
          AND json_extract(p.data, '$.state.status') = 'completed'
        UNION ALL
        SELECT json_extract(j.value, '$.state.input.id'), 0, coalesce(sv.directory, '')
        FROM ${COUNTED_FROM}, json_each(m.data, '$.content') j
        WHERE ${COUNTED_WHERE} AND m.time_created >= ? AND m.time_created <= ?
          AND instr(m.data, '"skill"') > 0 AND json_extract(j.value, '$.name') = 'skill'
          AND json_extract(j.value, '$.state.status') = 'completed'
        UNION ALL
        SELECT json_extract(j.value, '$.id'), 1, coalesce(sv.directory, '')
        FROM ${COUNTED_FROM}, json_each(m.data, '$.skills') j
        WHERE m.type = 'user' AND (sv.fork_session_id IS NULL OR m.time_created >= sv.time_created)
          AND m.time_created >= ? AND m.time_created <= ?
          AND instr(m.data, '"skills"') > 0
      ) WHERE skill IS NOT NULL`,
    )
    .all(from, to, from, to, from, to) as Array<{
    skill: string
    invoked: number
    directory: string
  }>
  return rows.map((r) => ({ skill: r.skill, invoked: r.invoked === 1, directory: r.directory }))
}
