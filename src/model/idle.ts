import type { IdleGap } from "../types.ts"
import { MINUTE } from "../shared/time.ts"

/** Columns in the root session's activity strip. */
export const ACTIVITY_BINS = 48

/** A pause with no message running anywhere in the session for longer than this is drawn as a short idle marker. */
export const IDLE_MS = 20 * MINUTE
/** Most of the timeline's width the idle markers may take together, and the most one marker takes. */
const IDLE_TOTAL = 0.3
const IDLE_EACH = 0.05

export type { IdleGap } from "../types.ts"

/** The gaps longer than `IDLE_MS` between the busy stretches of `spans` ([start, end] pairs, ms). */
export function idleGaps(spans: [number, number][]): IdleGap[] {
  const sorted = [...spans].sort((a, b) => a[0] - b[0])
  const gaps: IdleGap[] = []
  let end = -Infinity
  for (const [t, e] of sorted) {
    if (end > -Infinity && t - end > IDLE_MS) gaps.push({ from: end, to: t })
    end = Math.max(end, e)
  }
  return gaps
}

/**
 * Maps a time in [first, last] to 0..1 along an axis where each idle gap is squeezed to a fixed small share
 * of the width, so a long pause doesn't stretch the busy parts into slivers.
 */
export function warpTime(first: number, last: number, gaps: IdleGap[]): (ms: number) => number {
  const share = gaps.length ? Math.min(IDLE_EACH, IDLE_TOTAL / gaps.length) : 0
  const busy = last - first - gaps.reduce((n, g) => n + (g.to - g.from), 0)
  if (!gaps.length || busy <= 0)
    return (ms) => Math.min(1, Math.max(0, (ms - first) / Math.max(1, last - first)))
  const scale = (1 - share * gaps.length) / busy
  return (ms) => {
    const t = Math.min(last, Math.max(first, ms))
    let idle = 0
    let passed = 0
    for (const g of gaps) {
      if (t >= g.to) {
        idle += g.to - g.from
        passed++
      } else if (t > g.from) {
        return (
          passed * share +
          (g.from - first - idle) * scale +
          ((t - g.from) / (g.to - g.from)) * share
        )
      } else break
    }
    return Math.min(1, passed * share + (t - first - idle) * scale)
  }
}
