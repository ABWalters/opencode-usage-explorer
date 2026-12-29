import type { Database } from "bun:sqlite"
import * as z from "zod/mini"
import type { ContextSession, SkillEntry, SkillUse } from "../../../model/context-report.ts"
import { count, list, record, text } from "./fields.ts"
import { isRecord } from "../../../shared/record.ts"
import { undecodableError } from "../probe.ts"
import { COUNTED_FROM, COUNTED_WHERE, rangeParams } from "../usage-sql.ts"
import type { Range } from "../usage-sql.ts"

/** The instruction key whose value is the skill list. */
const SKILL_KEY = "core/skill-guidance"

const SkillList = z.array(z.object({ id: z.string(), name: z.string(), description: z.string() }))
const KeyHashes = z.record(z.string(), z.string())

/**
 * Sessions with a counted message in the range. Each is then checked on its first counted message,
 * which decides whether the session is measured.
 */
const CANDIDATES = `SELECT DISTINCT m.session_id AS id
  FROM ${COUNTED_FROM}
  WHERE ${COUNTED_WHERE} AND m.time_created >= ? AND m.time_created <= ?`

/** The session's first counted message, whether or not it carries usage. */
const FIRST_MESSAGE = `SELECT m.time_created AS at, m.data AS data
  FROM ${COUNTED_FROM}
  WHERE ${COUNTED_WHERE} AND m.session_id = ?
  ORDER BY m.seq LIMIT 1`

/** The first user message: its text and the skills the user named in it. */
const FIRST_USER = `SELECT data FROM session_message
  WHERE session_id = ? AND type = 'user' ORDER BY seq LIMIT 1`

/**
 * The measured start and agent of a first message, or null when it is not a request with a model
 * and usage. A first step that was interrupted has no usage, so the session is not measured.
 */
function measuredOf(
  data: Record<string, unknown>,
): { measured: number; agent: string; provider: string } | null {
  const model = record(data.model)
  if (!isRecord(data.tokens) || text(model.providerID) === "" || text(model.id) === "") {
    return null
  }
  const tokens = record(data.tokens)
  const cache = record(tokens.cache)
  return {
    measured: count(tokens.input) + count(cache.read) + count(cache.write),
    agent: text(data.agent),
    provider: text(model.providerID),
  }
}

/**
 * The characters of the first user message: its text, and the text of each skill the user named
 * in it. The model reads both before it does any work.
 */
function firstMessageCharsOf(data: Record<string, unknown>): number {
  const skills = list(data.skills).reduce((sum, skill) => sum + text(skill.text).length, 0)
  return text(data.text).length + skills
}

/**
 * The starting context of every session whose first counted message falls in the range. A session
 * whose first counted message is not a request with usage (an interrupted first step, for example)
 * is kept out and counted as `unmeasured`. A session with no instruction record, or no skill list,
 * is kept with a zero skill list. A fork copies its parent's history, so its first message is not
 * a fresh start; forks are not kept and `forked` counts them.
 */
export function readContextSessions(
  db: Database,
  range: Range,
): { sessions: Array<ContextSession>; unmeasured: number; forked: number } {
  const candidates = db.query(CANDIDATES).all(...rangeParams(range)) as Array<{ id: string }>
  const first = db.query(FIRST_MESSAGE)
  const meta = db.query(
    "SELECT parent_id AS parent, directory, fork_session_id AS fork FROM session_v2 WHERE id = ?",
  )
  const userMessage = db.query(FIRST_USER)
  const compaction = db.query(
    "SELECT 1 AS hit FROM session_message WHERE session_id = ? AND type = 'compaction' LIMIT 1",
  )
  const instructions = db.query(
    "SELECT initial_values AS initial FROM instruction_state WHERE session_id = ?",
  )
  const blobs = blobReader(db)

  const sessions: Array<ContextSession> = []
  let unmeasured = 0
  let forked = 0
  for (const { id } of candidates) {
    const message = first.get(id) as { at: number; data: string } | null
    if (!message || message.at < range.from || message.at > range.to) {
      continue
    }
    const owner = meta.get(id) as {
      parent: string | null
      directory: string | null
      fork: string | null
    } | null
    if (owner?.fork) {
      forked++
      continue
    }
    const request = measuredOf(recordOf(message.data))
    if (!request || request.measured <= 0) {
      unmeasured++
      continue
    }
    const userRow = userMessage.get(id) as { data: string } | null
    const row = instructions.get(id) as { initial: string } | null
    const parts = row ? decodeRecord(row.initial, blobs) : { skills: null, partChars: {} }
    sessions.push({
      id,
      parent: owner?.parent ?? null,
      agent: request.agent,
      provider: request.provider,
      directory: owner?.directory ?? "",
      firstAt: message.at,
      measured: request.measured,
      firstMessageChars: userRow ? firstMessageCharsOf(recordOf(userRow.data)) : 0,
      compacted: compaction.get(id) !== null,
      record: row !== null,
      skills: parts.skills,
      partChars: parts.partChars,
    })
  }
  return { sessions, unmeasured, forked }
}

function recordOf(json: string): Record<string, unknown> {
  return record(decodeJson(json, "message"))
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

function decodeJson(json: string, what: string): unknown {
  try {
    return JSON.parse(json)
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
      const parsed = SkillList.safeParse(value)
      if (!parsed.success) {
        throw undecodableError(`skill list (${SKILL_KEY})`)
      }
      skills = parsed.data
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

/** One skill use in the range, with the directory of the session that made it. */
type UseRow = SkillUse & { directory: string }

/**
 * Every skill use in the range, from any session: completed `skill` tool calls, in either storage
 * form, and skills the user named in a message. Each follows the counting rule of `COUNTED_WHERE`,
 * so a fork's copied history does not count again. A failed or unfinished call is not a use. The
 * caller decides which sessions count, such as leaving out temp directories.
 */
export function readSkillUses(db: Database, range: Range): Array<UseRow> {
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
