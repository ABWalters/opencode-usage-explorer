import { Database } from "bun:sqlite"
import { homedir } from "node:os"
import { join } from "node:path"

/**
 * Reads OpenCode's own database, read-only, one query per view. OpenCode's HTTP API only lists
 * messages per session with their full content, which is far more data than usage needs, so usage
 * is taken from the database instead. Nothing is cached: every call opens, queries and closes.
 */

const DAY = 24 * 3_600_000
export const QUARTER = 900_000
/** How far back the heatmap can look. */
export const LOOKBACK_MS = 400 * DAY

export function defaultDatabasePath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OPENCODE_USAGE_DB) return env.OPENCODE_USAGE_DB
  return join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "opencode", "opencode.db")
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
