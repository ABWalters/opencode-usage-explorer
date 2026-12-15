import { Database } from "bun:sqlite"
import { mkdirSync, rmSync } from "node:fs"
import { dirname } from "node:path"
import { QUARTER } from "../db/usage-sql.ts"

/**
 * The rollup's own SQLite file: a pure cache of the source's usage rows, per quarter, session and
 * model, plus a fingerprint of the source's messages per quarter. Bump `VERSION` when the layout
 * changes; a file with another version is dropped and rebuilt.
 */
export const VERSION = "3"

/**
 * The rolled interval [lo, hi), the time of the last full fingerprint check (`verified`, ms on the
 * server's clock), and the size of the next back-fill chunk (`chunk`, ms).
 */
export type Meta = {
  lo: number
  hi: number
  verified?: number
  chunk?: number
}

/** One stored row: a session's usage with one model inside one quarter. */
export type StoredRow = {
  q: number
  sid: string
  model: string
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
  first: number
  last: number
}

/** The source's messages in one quarter: their count and the sum of their times modulo a prime. */
export type QuarterPrint = { q: number; n: number; sig: number }

const SCHEMA = `
CREATE TABLE usage (q INTEGER, sid TEXT, model TEXT, input INTEGER, output INTEGER,
  reasoning INTEGER, cacheRead INTEGER, cacheWrite INTEGER, cost REAL, first INTEGER, last INTEGER,
  PRIMARY KEY (q, sid, model)) WITHOUT ROWID;
CREATE TABLE fp (q INTEGER PRIMARY KEY, n INTEGER, sig INTEGER) WITHOUT ROWID;
CREATE TABLE meta (key TEXT PRIMARY KEY, value);`

const MEMORY = ":memory:"

/** Opens (or creates) the rollup file in WAL mode; a schema of another version is replaced. */
export function openStore(path: string): Database {
  if (path !== MEMORY) mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path)
  try {
    db.run("PRAGMA busy_timeout = 5000")
    if (path !== MEMORY) db.run("PRAGMA journal_mode = WAL")
    if (versionOf(db) !== VERSION) {
      db.exec("DROP TABLE IF EXISTS usage; DROP TABLE IF EXISTS fp; DROP TABLE IF EXISTS meta;")
      db.exec(SCHEMA)
      db.run("INSERT INTO meta VALUES ('version', ?)", [VERSION])
    }
    return db
  } catch (e) {
    db.close()
    throw e
  }
}

function versionOf(db: Database): string | undefined {
  try {
    const row = db.query("SELECT value FROM meta WHERE key = 'version'").get() as {
      value: string
    } | null
    return row?.value
  } catch {
    return undefined
  }
}

/** The file and its WAL and shared-memory side files. */
export function removeStoreFiles(path: string) {
  if (path === MEMORY) return
  for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true })
}

/** True for errors that mean the file itself is damaged, so it should be dropped. */
export function isCorrupt(e: unknown): boolean {
  const text = `${(e as { code?: string })?.code ?? ""} ${(e as Error)?.message ?? ""}`
  return /CORRUPT|NOTADB|not a database|malformed|disk I\/O/i.test(text)
}

/** The stored meta, or undefined before the first build. */
export function readMeta(db: Database): Meta | undefined {
  const rows = db.query("SELECT key, value FROM meta").all() as Array<{
    key: string
    value: string | number
  }>
  const m = new Map(rows.map((r) => [r.key, Number(r.value)]))
  if (!m.has("lo") || !m.has("hi")) return undefined
  return {
    lo: m.get("lo") as number,
    hi: m.get("hi") as number,
    verified: m.get("verified"),
    chunk: m.get("chunk"),
  }
}

/** The stored fingerprint of the quarters in [a, b), in quarter order. */
export function storedPrints(db: Database, a: number, b: number): QuarterPrint[] {
  return db
    .query("SELECT q, n, sig FROM fp WHERE q >= ? AND q <= ? ORDER BY q")
    .all(Math.floor(a / QUARTER), Math.floor((b - 1) / QUARTER)) as QuarterPrint[]
}

/** Empties the rollup and starts it over at `at` (an empty interval). */
export function reset(db: Database, at: number) {
  db.transaction(() => {
    db.run("DELETE FROM usage")
    db.run("DELETE FROM fp")
    db.run("DELETE FROM meta WHERE key IN ('lo', 'hi', 'verified', 'chunk')")
    writeMeta(db, { lo: at, hi: at })
  }).immediate()
}

/** Another process changed the rollup between a chunk's read and its commit. */
export class StaleRollup extends Error {
  constructor() {
    super("the rollup changed under this chunk")
  }
}

const sameInterval = (a: Meta | undefined, b: Meta) =>
  a !== undefined && a.lo === b.lo && a.hi === b.hi

/**
 * Stores one chunk's rows, its quarter fingerprints and the new meta in one transaction, so a partial
 * build stays valid. Rows and prints are additive: a quarter an edge sat inside merges into what is
 * already stored for it. The transaction takes the write lock first and re-reads the meta: `from` is the
 * interval the chunk was planned against, and a different one (another process moved an edge) throws
 * `StaleRollup` before anything is written. A `from` of undefined skips the check (meta-only updates).
 */
export function commit(
  db: Database,
  rows: StoredRow[],
  prints: QuarterPrint[],
  meta: Meta,
  from?: Meta,
) {
  db.transaction(() => {
    if (from && !sameInterval(readMeta(db), from)) throw new StaleRollup()
    // Only the quarter an edge sat inside can already hold rows: those merge. Any other row is new,
    // so a clash there means the rows and the meta disagree, and it must fail (see `StaleRollup`).
    const merging = mergingQuarters(from, meta)
    const insert = db.prepare(
      `INSERT INTO usage VALUES ($q, $sid, $model, $input, $output, $reasoning, $cacheRead,
        $cacheWrite, $cost, $first, $last)`,
    )
    const merge = db.prepare(
      `INSERT INTO usage VALUES ($q, $sid, $model, $input, $output, $reasoning, $cacheRead,
        $cacheWrite, $cost, $first, $last)
       ON CONFLICT (q, sid, model) DO UPDATE SET input = input + excluded.input,
        output = output + excluded.output, reasoning = reasoning + excluded.reasoning,
        cacheRead = cacheRead + excluded.cacheRead, cacheWrite = cacheWrite + excluded.cacheWrite,
        cost = cost + excluded.cost, first = min(first, excluded.first),
        last = max(last, excluded.last)`,
    )
    for (const r of rows)
      (merging.has(r.q) ? merge : insert).run({
        $q: r.q,
        $sid: r.sid,
        $model: r.model,
        $input: r.input,
        $output: r.output,
        $reasoning: r.reasoning,
        $cacheRead: r.cacheRead,
        $cacheWrite: r.cacheWrite,
        $cost: r.cost,
        $first: r.first,
        $last: r.last,
      })
    const put = db.prepare("INSERT INTO fp VALUES (?, ?, ?)")
    const putMerge = db.prepare(
      `INSERT INTO fp VALUES (?, ?, ?) ON CONFLICT (q) DO UPDATE SET n = n + excluded.n,
        sig = sig + excluded.sig`,
    )
    for (const p of prints) (merging.has(p.q) ? putMerge : put).run(p.q, p.n, p.sig)
    writeMeta(db, meta)
  }).immediate()
}

/**
 * The quarters a chunk may add to: the ones holding the old edges, when an edge moved and sat inside
 * a quarter (its rows are partly stored already).
 */
function mergingQuarters(from: Meta | undefined, meta: Meta): Set<number> {
  const out = new Set<number>()
  if (!from) return out
  if (meta.lo < from.lo) out.add(Math.floor(from.lo / QUARTER))
  if (meta.hi > from.hi) out.add(Math.floor(from.hi / QUARTER))
  return out
}

/** Writes the meta keys that are set; `verified` and `chunk` are optional. */
function writeMeta(db: Database, meta: Meta) {
  const put = db.prepare("INSERT OR REPLACE INTO meta VALUES (?, ?)")
  put.run("lo", meta.lo)
  put.run("hi", meta.hi)
  if (meta.verified !== undefined) put.run("verified", meta.verified)
  if (meta.chunk !== undefined) put.run("chunk", meta.chunk)
}

/** Stores only new meta (no rows): used when a full check passes. */
export function touchMeta(db: Database, meta: Meta, from: Meta) {
  commit(db, [], [], meta, from)
}
