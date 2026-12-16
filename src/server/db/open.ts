import { Database } from "bun:sqlite"
import { realpathSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/**
 * Opens OpenCode's own database, read-only. OpenCode's HTTP API only lists messages per session
 * with their full content, which is far more data than usage needs, so usage is taken from the
 * database instead. This folder is the only code that imports `bun:sqlite` as a value.
 */

export function defaultDatabasePath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OPENCODE_USAGE_DB) return env.OPENCODE_USAGE_DB
  return join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "opencode", "opencode.db")
}

/** The database's real path, so a symlink to it yields the same key; unresolved if missing. */
export function resolvedPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/**
 * Memory-maps the file for reads, which speeds up a cold scan of the rollup source. Read-only, so
 * it cannot change the file.
 */
const MMAP_BYTES = 256 * 1024 * 1024

export function openReadonly(path: string): Database {
  const db = new Database(path, { readonly: true })
  db.run(`PRAGMA mmap_size = ${MMAP_BYTES}`)
  return db
}
