import { QUARTER } from "../db/usage-sql.ts"

const MINUTE = 60_000
const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Data newer than this is never stored: messages in flight still change, so it is read live. */
export const HOT_MS = 2 * DAY
/** Forward fill chunk. Each chunk is one scan of the source. */
export const FORWARD_CHUNK = HOUR
/** The first back-fill chunk; later ones follow the rows they read (see `nextChunk`). */
export const BACK_CHUNK = DAY
export const MINUTE_MS = MINUTE
export const MIN_CHUNK = QUARTER
export const MAX_CHUNK = 2 * DAY
/**
 * The source rows (messages) a back-fill chunk should hold. A cold read costs about 1.5 ms a message,
 * so this keeps one chunk near 100 ms: a slice then ends near its budget, not a whole chunk over it.
 */
export const TARGET_ROWS = 64
/** The per-call fingerprint check covers this much of the newest stored history. */
export const RECENT_MS = HOT_MS
/** A full fingerprint check (the whole stored interval) runs at most this often. */
export const FULL_CHECK_MS = 10 * 60 * 1000
/** The rollup may trail the clock by this much before the indexer forward-fills it. */
export const LAG_MS = HOUR

export const quarterDown = (ms: number) => Math.floor(ms / QUARTER) * QUARTER
export const quarterUp = (ms: number) => Math.ceil(ms / QUARTER) * QUARTER

/**
 * The size of the next back-fill chunk, from the rows the last one held rather than the time it took:
 * a chunk that held twice the target halves, one that held half doubles (at most 4x per step). The
 * size is a property of the data's density, so a slow disk does not shrink it, and it grows back as
 * soon as the chunks are small.
 */
export function nextChunk(size: number, rows: number): number {
  const ratio = Math.min(4, Math.max(0.25, TARGET_ROWS / Math.max(rows, 1)))
  return quarterDown(Math.min(MAX_CHUNK, Math.max(MIN_CHUNK, size * ratio)))
}

/** The start of the hot window for a clock reading: everything from here on is read live. */
export const hotFrom = (now: number) => quarterDown(now - HOT_MS)

/** A half-open span of ms, [a, b). */
export type Span = [number, number]

/** `rolled` is a quarter-aligned span served from the rollup; `live` spans are read from the source. */
export type Plan = { rolled?: Span; live: Span[] }

/**
 * Splits the wanted times [from, to) into the whole quarters the rollup serves (inside
 * [lo, servedHi)) and the live fringes around them. Times below `lo` are not served: the rollup
 * has not reached them yet, so they are left out rather than read live.
 */
export function plan(from: number, to: number, lo: number, servedHi: number): Plan {
  const start = Math.max(from, lo)
  if (start >= to) return { live: [] }
  const a = quarterUp(start)
  const b = Math.min(quarterDown(to), servedHi)
  if (a >= b) return { live: [[start, to]] }
  const live: Span[] = []
  if (start < a) live.push([start, a])
  if (b < to) live.push([b, to])
  return { rolled: [a, b], live }
}
