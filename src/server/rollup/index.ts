import type { Database } from "bun:sqlite"
import type { Verify } from "./check.ts"
import { type Phases, timed } from "./profile.ts"
import type { QuarterRow, SessionModelRow } from "./query.ts"
import { liveQuarters, liveSessions, rolledQuarters, rolledSessions } from "./query.ts"
import { isCorrupt, openStore, readMeta, removeStoreFiles } from "./store.ts"
import { behindRollup, syncRollup } from "./sync.ts"
import { hotFrom, plan, quarterDown, type Span } from "./window.ts"

export { defaultRollupPath } from "./path.ts"
export type { QuarterRow, SessionModelRow } from "./query.ts"

export type RollupOptions = {
  /** The rollup file; ":memory:" keeps it for this call only. */
  path: string
  /** The clock: the hot window is the last two days before it. */
  now: number
  budgetMs: number
  /** Whether a call with no budget still runs one back-fill chunk (default true). */
  atLeastOne?: boolean
  /** How stored rows are checked (see `Verify`); defaults to a full check. */
  verify?: Verify
  onChunk?: () => void
  /** Request-path timing, filled in by this call (see `Phases`). */
  phases?: Phases
}

/**
 * One request's view of the rollup over one source database. `sync` brings the rollup up to date
 * for the range a request needs; the two query methods then answer from rolled quarters plus live
 * reads of the source for the rest. Ranges are inclusive, in ms. `behind` is true while an
 * indexer has work left (see `behindRollup`).
 */
export type Rollup = {
  readonly now: number
  /** Fills the rollup toward `from` within the budget. False while older days are still missing. */
  sync(from: number): boolean
  behind(): boolean
  quarterModels(from: number, to: number): QuarterRow[]
  sessionModels(from: number, to: number): SessionModelRow[]
}

/** Memory-only rollups, one per source database, kept for the process when the file is unusable. */
const memory = new Map<string, Database>()

function memoryFor(sourcePath: string): Database {
  let db = memory.get(sourcePath)
  if (!db) {
    db = openStore(":memory:")
    memory.set(sourcePath, db)
  }
  return db
}

function tryOpen(path: string): Database | undefined {
  try {
    return openStore(path)
  } catch (e) {
    if (!isCorrupt(e)) return undefined
    removeStoreFiles(path)
    try {
      return openStore(path)
    } catch {
      return undefined
    }
  }
}

/**
 * Runs `use` with the rollup for `src`. The rollup file is opened for the call and closed after it.
 * A corrupt file is removed and the call retried once on a new one; any other failure, or a file
 * that cannot be opened, answers from a memory rollup instead, so the cache never fails a request.
 */
export function withRollup<T>(
  src: Database,
  sourcePath: string,
  opts: RollupOptions,
  use: (rollup: Rollup) => T,
): T {
  for (let round = 0; round < 2; round++) {
    const db = tryOpen(opts.path)
    if (!db) break
    try {
      return use(makeRollup(src, db, opts))
    } catch (e) {
      if (!isCorrupt(e) || round === 1) break
      removeStoreFiles(opts.path)
    } finally {
      db.close()
    }
  }
  return use(makeRollup(src, memoryFor(sourcePath), opts))
}

function makeRollup(src: Database, db: Database, opts: RollupOptions): Rollup {
  const { now } = opts
  const hot = hotFrom(now)
  /** The part of the wanted range [from, to] that the rollup serves, and the live spans. */
  const planFor = (from: number, to: number) => {
    const meta = readMeta(db) ?? { lo: hot, hi: hot, n: 0 }
    // Only whole quarters are served from the rollup: a partial quarter at either edge is read live.
    return plan(Math.ceil(from), Math.floor(to) + 1, meta.lo, Math.min(quarterDown(meta.hi), hot))
  }
  return {
    now,
    sync: (from) => timed(opts.phases, "sync", () => syncRollup(src, db, now, from, opts)),
    behind: () => behindRollup(src, db, now),
    quarterModels(from, to) {
      const p = planFor(from, to)
      return [
        ...rolledPart(p.rolled, (s) => rolledQuarters(db, s)),
        ...timed(opts.phases, "live", () => liveQuarters(src, p.live)),
      ]
    },
    sessionModels(from, to) {
      const p = planFor(from, to)
      return [
        ...rolledPart(p.rolled, (s) => rolledSessions(db, s)),
        ...timed(opts.phases, "live", () => liveSessions(src, p.live)),
      ]
    },
  }
  function rolledPart<T>(span: Span | undefined, read: (s: Span) => T[]): T[] {
    return span ? timed(opts.phases, "rolled", () => read(span)) : []
  }
}
