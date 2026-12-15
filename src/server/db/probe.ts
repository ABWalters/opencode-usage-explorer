import type { Database } from "bun:sqlite"
import { DbError } from "./errors.ts"

/**
 * The tables and columns the SQL reads. The JSON paths inside `data` cannot be checked here, so a
 * fixture test against the latest OpenCode guards those. A newer migration alone is not a failure:
 * only a missing table or column is.
 */
const NEEDED: Record<string, string[]> = {
  session_v2: ["id", "parent_id", "title", "agent", "time_created"],
  session_message: ["id", "session_id", "type", "time_created", "time_updated", "data"],
  session_part: ["message_id", "type", "data"],
}

/** What the database lacks, as short phrases such as `column session_message.data`. */
export function missingFrom(db: Database): string[] {
  const missing: string[] = []
  for (const [table, columns] of Object.entries(NEEDED)) {
    const have = new Set(
      (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name),
    )
    if (have.size === 0) missing.push(`table ${table}`)
    else for (const c of columns) if (!have.has(c)) missing.push(`column ${table}.${c}`)
  }
  return missing
}

/** Throws the one `unsupported-schema` error when the database lacks something the SQL needs. */
export function assertSupported(db: Database): void {
  const missing = missingFrom(db)
  if (missing.length === 0) return
  throw new DbError(
    "unsupported-schema",
    `This OpenCode version is not supported: ${missing.join(", ")} missing. ` +
      "Update OpenCode or the plugin.",
  )
}
