import type { Database } from "bun:sqlite"
import { checked, fullCheckDue, type Verify } from "./check.ts"
import type { ChunkTrace } from "./profile.ts"
import { backStart, fingerprintByQuarter, floorOf, forwardEnd, readChunk } from "./source.ts"
import { commit, type Meta, readMeta, reset, StaleRollup } from "./store.ts"
import {
  BACK_CHUNK,
  FORWARD_CHUNK,
  hotFrom,
  LAG_MS,
  nextChunk,
  quarterDown,
  TARGET_ROWS,
} from "./window.ts"

export type SyncOptions = {
  /** Time this call may spend on back-fill chunks. Zero means none. */
  budgetMs: number
  /** Run one chunk even past the budget (the default). The request path sets it false. */
  atLeastOne?: boolean
  /** Defaults to `full`: exact, and what the invalidation tests rely on. */
  verify?: Verify
  /** Test hook: called after each chunk is committed. */
  onChunk?: () => void
  /** Timing hook: called with each chunk committed (see `ChunkTrace`). */
  trace?: (c: ChunkTrace) => void
}

const MAX_ATTEMPTS = 4

/**
 * Brings the rollup up to date for a request that wants data from `from` on: checks the stored
 * quarters, forward-fills to the hot window (no budget), then back-fills toward `from` within the
 * budget. Returns true once the back edge covers `from`. Never throws on a racing writer: it plans
 * again from what is stored.
 */
export function syncRollup(
  src: Database,
  db: Database,
  now: number,
  from: number,
  o: SyncOptions,
): boolean {
  return attempt(db, now, () => advance(src, db, now, from, o))
}

/**
 * One indexer slice: back-fills toward the oldest message (no `from`) within the budget, checking
 * with `due` by default. Returns true when nothing is left to do (see `behindRollup`).
 */
export function indexRollup(src: Database, db: Database, now: number, o: SyncOptions): boolean {
  attempt(db, now, () => advance(src, db, now, undefined, { verify: "due", ...o }))
  return !behindRollup(src, db, now)
}

/**
 * True while the rollup still has work: it trails the clock by more than `LAG_MS`, does not reach
 * the oldest message, or its last full check is due. Reads only meta and the index.
 */
export function behindRollup(src: Database, db: Database, now: number): boolean {
  const meta = readMeta(db)
  if (!meta) return true
  const hot = hotFrom(now)
  if (meta.hi < hot - LAG_MS) return true
  if (meta.lo > targetFor(src, hot, undefined)) return true
  return fullCheckDue(meta, now)
}

/** The newest quarter the rollup must reach: the later of `from` and the oldest message. */
function targetFor(src: Database, hot: number, from: number | undefined): number {
  const floor = floorOf(src) ?? hot
  return from === undefined ? floor : Math.max(quarterDown(Math.ceil(from)), floor)
}

function advance(
  src: Database,
  db: Database,
  now: number,
  from: number | undefined,
  o: SyncOptions,
): boolean {
  const hot = hotFrom(now)
  let meta = checked(src, db, hot, now, o.verify ?? "full")
  const pace = pacer(o)
  while (meta.hi < hot && pace.may()) {
    const want = Math.min(hot, meta.hi + FORWARD_CHUNK)
    const end = forwardEnd(src, meta.hi, want, TARGET_ROWS)
    meta = pace.run(() => addChunk(src, db, meta, meta.hi, end, "hi", o))
  }
  const target = targetFor(src, hot, from)
  while (meta.lo > target && pace.may()) {
    meta = pace.run(() => addBack(src, db, meta, target, o))
  }
  return meta.lo <= target
}

/** The next back chunk: the newest window above `floor` that holds at most `TARGET_ROWS` messages. */
function addBack(src: Database, db: Database, meta: Meta, floor: number, o: SyncOptions): Meta {
  const start = backStart(src, floor, meta.lo, meta.chunk ?? BACK_CHUNK, TARGET_ROWS)
  return addChunk(src, db, meta, start, meta.lo, "lo", o)
}

/**
 * Keeps a call within its budget. The first chunk always runs (unless `atLeastOne` is false); after
 * that a chunk starts only if the time left covers the last chunk's duration, so a slice ends near
 * its budget instead of overrunning by a whole chunk.
 */
function pacer(o: SyncOptions) {
  const started = performance.now()
  let lastMs = 0
  let ran = false
  return {
    may: () =>
      (o.atLeastOne !== false && !ran) || performance.now() - started + lastMs < o.budgetMs,
    run<T>(work: () => T): T {
      ran = true
      const t = performance.now()
      const out = work()
      lastMs = performance.now() - t
      return out
    },
  }
}

/** Reads [a, b) from the source and stores it as the new forward (`hi`) or back (`lo`) edge. */
function addChunk(
  src: Database,
  db: Database,
  meta: Meta,
  a: number,
  b: number,
  edge: "hi" | "lo",
  o: SyncOptions,
): Meta {
  const t0 = performance.now()
  const prints = fingerprintByQuarter(src, a, b)
  const rows = readChunk(src, a, b)
  const messages = prints.reduce((t, p) => t + p.n, 0)
  const next: Meta =
    edge === "hi"
      ? { ...meta, hi: b }
      : { ...meta, lo: a, chunk: nextChunk(meta.chunk ?? BACK_CHUNK, messages) }
  commit(db, rows, prints, next, meta)
  o.onChunk?.()
  o.trace?.({ edge, a, b, messages, ms: performance.now() - t0 })
  return next
}

/**
 * Runs `run`, planning again when another process moved an edge (`StaleRollup`). A duplicate row
 * means the stored rows and meta disagree: the rollup is reset once and the run starts over.
 */
function attempt<T>(db: Database, now: number, run: () => T): T {
  let resets = 0
  for (let i = 0; ; i++) {
    try {
      return run()
    } catch (e) {
      if (e instanceof StaleRollup && i < MAX_ATTEMPTS - 1) continue
      if (!isConstraint(e) || resets++ > 0) throw e
      reset(db, hotFrom(now))
    }
  }
}

function isConstraint(e: unknown): boolean {
  return /constraint/i.test(
    `${(e as { code?: string })?.code ?? ""} ${(e as Error)?.message ?? ""}`,
  )
}
