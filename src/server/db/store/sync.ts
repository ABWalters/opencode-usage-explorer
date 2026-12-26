import { Database } from "bun:sqlite"
import { existsSync } from "node:fs"
import { DbError, missingDatabase } from "../errors.ts"
import { openReadonly, resolvedPath } from "../open.ts"
import { assertStoreSupported } from "../probe.ts"
import { MINUTE } from "../../../shared/time.ts"
import { prepareStoreFile, removeStoreFiles, storePathFor } from "./paths.ts"
import { refreshStore } from "./refresh.ts"
import type { RefreshResult } from "./refresh.ts"
import { isCurrent, readMeta } from "./schema.ts"

/** A store problem the user can act on: the store is missing, or not current. */
export class StoreError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "StoreError"
  }
}

export const NOT_READY =
  "The usage store is missing or was built by another version. Run `usage-explorer sync`."

/** How long SQLite waits for a lock before it reports it busy. */
const LOCK_WAIT_MS = MINUTE

/**
 * How many times an open is retried when SQLite still reports the file busy. Opening the store
 * for the first time can race with another process's first open (SQLite does not always run the
 * busy handler for the WAL switch), so the open is retried with a short random pause.
 */
const OPEN_ATTEMPTS = 400

export type SyncOutcome = { storePath: string; result: RefreshResult; ms: number }

/** Opens OpenCode's database read-only and checks that this version can read it. */
export function openSource(path: string): Database {
  if (!existsSync(path)) {
    throw missingDatabase(path)
  }
  const db = openReadonly(path)
  try {
    assertStoreSupported(db)
  } catch (error) {
    db.close()
    throw isCorruption(error) ? damagedSource() : error
  }
  return db
}

function damagedSource(): DbError {
  return new DbError(
    "source-damaged",
    "OpenCode's database could not be read; it may be damaged. The usage store was kept.",
  )
}

/**
 * Refreshes the store for one source database, or rebuilds it. One writer at a time: the refresh
 * holds the store's write lock, and a second process waits for it.
 *
 * Corruption can come from either file. A damaged store is removed and rebuilt once, but only
 * after SQLite's own check confirms the store is bad. A damaged source leaves the store as it
 * was, and the user is told to retry or to check OpenCode's database.
 */
export function syncStore(opts: {
  sourcePath: string
  dir: string
  rebuild: boolean
  now?: number
}): SyncOutcome {
  const started = performance.now()
  const storePath = storePathFor(opts.sourcePath, opts.dir)
  const source = openSource(opts.sourcePath)
  const now = opts.now ?? Date.now()
  const sourceKey = resolvedPath(opts.sourcePath)
  try {
    let result: RefreshResult
    try {
      result = writeStore(storePath, source, { sourceKey, rebuild: opts.rebuild, now })
    } catch (error) {
      if (!isCorruption(error)) {
        throw error
      }
      if (!storeIsDamaged(storePath)) {
        throw damagedSource()
      }
      removeStoreFiles(storePath)
      result = writeStore(storePath, source, { sourceKey, rebuild: true, now })
    }
    return { storePath, result, ms: performance.now() - started }
  } finally {
    source.close()
  }
}

function writeStore(
  storePath: string,
  source: Database,
  opts: { sourceKey: string; rebuild: boolean; now: number },
): RefreshResult {
  prepareStoreFile(storePath)
  const store = beginWrite(storePath)
  try {
    try {
      const result = refreshStore(store, source, {
        sourcePath: opts.sourceKey,
        rebuild: opts.rebuild,
        now: opts.now,
      })
      store.run("COMMIT")
      return result
    } catch (error) {
      store.run("ROLLBACK")
      throw error
    }
  } finally {
    store.close()
  }
}

/**
 * Opens the store for writing and takes its write lock. Each step that can wait on another
 * process is inside the retry; nothing is written before the lock is held.
 */
function beginWrite(storePath: string): Database {
  return retryBusy(() => {
    const store = new Database(storePath)
    try {
      store.run(`PRAGMA busy_timeout = ${LOCK_WAIT_MS}`)
      store.run("PRAGMA journal_mode = WAL")
      store.run("PRAGMA synchronous = NORMAL")
      store.run("BEGIN IMMEDIATE")
      return store
    } catch (error) {
      store.close()
      throw error
    }
  })
}

/** Runs `attempt` again while SQLite reports the file busy, up to `OPEN_ATTEMPTS` times. */
function retryBusy<T>(attempt: () => T): T {
  for (let tries = 1; ; tries++) {
    try {
      return attempt()
    } catch (error) {
      if (!isBusy(error) || tries >= OPEN_ATTEMPTS) {
        throw error
      }
      pause(5 + Math.random() * 25)
    }
  }
}

function pause(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === "string" ? code : ""
}

function isBusy(error: unknown): boolean {
  return codeOf(error).startsWith("SQLITE_BUSY")
}

/** Errors that mean a file is not a usable SQLite database, in whole or in part. */
function isCorruption(error: unknown): boolean {
  const code = codeOf(error)
  return code === "SQLITE_NOTADB" || code.startsWith("SQLITE_CORRUPT")
}

/**
 * True when SQLite's own check fails on the store file. A store that cannot be opened for
 * that reason is damaged too; a store that is only busy is not.
 */
function storeIsDamaged(storePath: string): boolean {
  if (!existsSync(storePath)) {
    return false
  }
  try {
    return retryBusy(() => {
      const db = new Database(storePath, { readonly: true })
      try {
        const row = db.query("PRAGMA quick_check(1)").get() as { quick_check: string } | null
        return row?.quick_check !== "ok"
      } finally {
        db.close()
      }
    })
  } catch (error) {
    return isCorruption(error)
  }
}

/**
 * A store built from scratch in memory, as the live side of `sync --check`. It runs the same
 * refresh as the disk store, so a difference points at the incremental path, not the rules.
 */
export function liveStore(source: Database, sourcePath: string, now: number): Database {
  const memory = new Database(":memory:")
  memory.run("BEGIN")
  refreshStore(memory, source, { sourcePath: resolvedPath(sourcePath), rebuild: true, now })
  memory.run("COMMIT")
  return memory
}

/**
 * Opens an existing store for reading, without refreshing it. Throws when the store is missing,
 * was built for another source or version, or is damaged. Other errors (such as a lock that
 * outlasts the retries) are passed on, not reported as a missing store.
 */
export function openReadyStore(sourcePath: string, dir: string): Database {
  const storePath = storePathFor(sourcePath, dir)
  if (!existsSync(storePath)) {
    throw new StoreError(NOT_READY)
  }
  return retryBusy(() => {
    const db = new Database(storePath, { readonly: true })
    try {
      db.run(`PRAGMA busy_timeout = ${LOCK_WAIT_MS}`)
      if (!isCurrent(readMeta(db), resolvedPath(sourcePath))) {
        throw new StoreError(NOT_READY)
      }
      return db
    } catch (error) {
      db.close()
      if (isCorruption(error)) {
        throw new StoreError(NOT_READY)
      }
      throw error
    }
  })
}
