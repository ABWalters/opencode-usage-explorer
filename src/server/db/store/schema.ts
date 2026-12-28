import type { Database } from "bun:sqlite"
import { CACHE_RULES_VERSION } from "../../../model/cache-rule.ts"

/**
 * The store's tables. The store is disposable: any change of layout or rules drops every table
 * and the next refresh loads them again. The tables are private; agents query through the CLI.
 */
const LAYOUT_VERSION = 5

const TABLES = ["meta", "sessions", "requests", "events"]

const DDL = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  parent_id TEXT,
  project TEXT,
  directory TEXT NOT NULL,
  temp INTEGER NOT NULL,
  forked INTEGER NOT NULL,
  created INTEGER NOT NULL,
  fp_messages INTEGER NOT NULL,
  fp_max_seq INTEGER,
  fp_message_updated INTEGER,
  fp_parts INTEGER NOT NULL,
  fp_part_updated INTEGER
);
CREATE TABLE requests (
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  message_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  started INTEGER NOT NULL,
  ended INTEGER NOT NULL,
  provider TEXT,
  model TEXT,
  variant TEXT NOT NULL,
  agent TEXT NOT NULL,
  finish TEXT NOT NULL,
  input INTEGER NOT NULL,
  output INTEGER NOT NULL,
  reasoning INTEGER NOT NULL,
  cache_read INTEGER NOT NULL,
  cache_write INTEGER NOT NULL,
  cost REAL NOT NULL,
  counted INTEGER NOT NULL,
  usable INTEGER NOT NULL,
  miss INTEGER NOT NULL,
  reason TEXT,
  trigger TEXT,
  resent INTEGER NOT NULL,
  PRIMARY KEY (session_id, seq)
);
CREATE INDEX requests_created ON requests (created);
CREATE TABLE events (
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  message_id TEXT NOT NULL,
  provider TEXT,
  model TEXT,
  created INTEGER NOT NULL,
  ended INTEGER NOT NULL,
  cost REAL NOT NULL,
  tokens INTEGER NOT NULL,
  PRIMARY KEY (session_id, seq)
);
`

/** The versions and source a store was built with, as stored in `meta`. */
type StoreMeta = { layout: string; rules: string; source: string; syncedAt: number | null }

function hasTables(db: Database): boolean {
  const rows = db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
    name: string
  }>
  const names = new Set(rows.map((row) => row.name))
  return TABLES.every((name) => names.has(name))
}

/** The stored meta, or undefined when the store has no tables yet. */
export function readMeta(db: Database): StoreMeta | undefined {
  if (!hasTables(db)) {
    return undefined
  }
  const rows = db.query("SELECT key, value FROM meta").all() as Array<{
    key: string
    value: string
  }>
  const values = new Map(rows.map((row) => [row.key, row.value]))
  return {
    layout: values.get("layout") ?? "",
    rules: values.get("rules") ?? "",
    source: values.get("source") ?? "",
    syncedAt: values.has("synced_at") ? Number(values.get("synced_at")) : null,
  }
}

/** True when the store can answer for this source with the current versions. */
export function isCurrent(meta: StoreMeta | undefined, source: string): boolean {
  return (
    meta !== undefined &&
    meta.layout === String(LAYOUT_VERSION) &&
    meta.rules === String(CACHE_RULES_VERSION) &&
    meta.source === source
  )
}

/**
 * Makes the store current. Drops every table and rebuilds the empty layout when the store is
 * new, from another version or source, or when `rebuild` is set. Returns true when it rebuilt.
 * Runs inside the caller's transaction, so a failure leaves the old store as it was.
 */
export function ensureSchema(db: Database, source: string, rebuild: boolean): boolean {
  if (!rebuild && isCurrent(readMeta(db), source)) {
    return false
  }
  for (const table of TABLES) {
    db.run(`DROP TABLE IF EXISTS ${table}`)
  }
  db.exec(DDL)
  db.run("INSERT INTO meta (key, value) VALUES ('layout', ?), ('rules', ?), ('source', ?)", [
    String(LAYOUT_VERSION),
    String(CACHE_RULES_VERSION),
    source,
  ])
  return true
}
