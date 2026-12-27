import type { Database } from "bun:sqlite"
import * as z from "zod/mini"
import { DbError } from "./errors.ts"

/**
 * The tables and columns the SQL reads. A newer migration alone is not a failure: only a missing
 * table or column, or a usage field that no longer decodes, is.
 */
const NEEDED: Record<string, Array<string>> = {
  session_v2: ["id", "parent_id", "fork_session_id", "title", "agent", "time_created"],
  session_message: ["id", "session_id", "type", "time_created", "time_updated", "data"],
  session_part: ["message_id", "type", "data"],
}

/**
 * What the CLI store reads on top of the plugin's columns. The plugin never reads these, so they
 * are checked only when the store opens a source; the plugin's own check is unchanged.
 */
const STORE_NEEDED: Record<string, Array<string>> = {
  session_v2: ["project_id"],
  session_message: ["seq"],
  session_part: ["session_id", "time_updated"],
  project: ["id", "worktree"],
}

/**
 * What the starting-context report reads. Only that command checks it, so a database without the
 * instruction records still serves every other command.
 */
const CONTEXT_NEEDED: Record<string, Array<string>> = {
  session_v2: ["directory"],
  instruction_state: ["session_id", "epoch_start", "initial_values"],
  instruction_blob: ["hash", "value"],
}

/** The usage fields of an assistant message, as the SQL reads them from `data`. */
const num = z.number()
const UsageFields = z.object({
  model: z.object({ providerID: z.string(), id: z.string() }),
  tokens: z.object({
    input: num,
    output: num,
    reasoning: num,
    cache: z.object({ read: num, write: num }),
  }),
  cost: z.optional(num),
})

/** What the database lacks, as short phrases such as `column session_message.data`. */
function missingFrom(db: Database, needed: Record<string, Array<string>>): Array<string> {
  const missing: Array<string> = []
  for (const [table, columns] of Object.entries(needed)) {
    const have = new Set(
      (db.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name),
    )
    if (have.size === 0) {
      missing.push(`table ${table}`)
    } else {
      for (const c of columns) {
        if (!have.has(c)) {
          missing.push(`column ${table}.${c}`)
        }
      }
    }
  }
  return missing
}

/**
 * The first usage field the newest finished assistant message fails to decode, as
 * `message field tokens.cache.read`; undefined when it decodes or no message has tokens yet.
 */
function undecodableField(db: Database): string | undefined {
  const row = db
    .query(
      `SELECT data FROM session_message
      WHERE type = 'assistant' AND json_extract(data, '$.tokens') IS NOT NULL
      ORDER BY time_created DESC LIMIT 1`,
    )
    .get() as { data: string } | null
  if (!row) {
    return undefined
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(row.data)
  } catch {
    return "message field data (not JSON)"
  }
  const result = UsageFields.safeParse(parsed)
  if (result.success) {
    return undefined
  }
  return `message field ${result.error.issues[0]?.path.join(".") || "data"}`
}

/** Throws the one `unsupported-schema` error when the database lacks something the SQL reads. */
export function assertSupported(db: Database): void {
  const missing = missingFrom(db, NEEDED)
  if (missing.length === 0) {
    const field = undecodableField(db)
    if (field) {
      missing.push(field)
    }
  }
  if (missing.length > 0) {
    throw unsupportedError(missing)
  }
}

/** The plugin's check, plus the columns only the CLI store reads. Used when the store opens. */
export function assertStoreSupported(db: Database): void {
  assertSupported(db)
  const missing = missingFrom(db, STORE_NEEDED)
  if (missing.length > 0) {
    throw unsupportedError(missing)
  }
}

/** Throws the one `unsupported-schema` error when the instruction records are missing. */
export function assertContextSupported(db: Database): void {
  const missing = missingFrom(db, CONTEXT_NEEDED)
  if (missing.length > 0) {
    throw unsupportedError(missing)
  }
}

/** The same error for a stored value that no longer decodes, named as `instruction blob`. */
export function undecodableError(what: string): DbError {
  return new DbError(
    "unsupported-schema",
    `This OpenCode version is not supported: ${what} does not decode. ` +
      "Update OpenCode or the plugin.",
  )
}

function unsupportedError(missing: Array<string>): DbError {
  return new DbError(
    "unsupported-schema",
    `This OpenCode version is not supported: ${missing.join(", ")} missing. ` +
      "Update OpenCode or the plugin.",
  )
}
