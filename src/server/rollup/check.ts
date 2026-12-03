import type { Database } from "bun:sqlite"
import { fingerprintByQuarter } from "./source.ts"
import { type Meta, type QuarterPrint, readMeta, reset, storedPrints, touchMeta } from "./store.ts"
import { FULL_CHECK_MS, RECENT_MS } from "./window.ts"

/**
 * How the stored rows are checked against the source before use. `recent` compares the newest
 * `RECENT_MS` of stored quarters (index-only); `full` compares the whole stored interval; `due` is
 * `full` only when the last full check is `FULL_CHECK_MS` old, otherwise `recent`.
 */
export type Verify = "recent" | "full" | "due"

export function fullCheckDue(meta: Meta, now: number): boolean {
  return meta.verified === undefined || now - meta.verified >= FULL_CHECK_MS
}

/**
 * The stored meta when the source still matches the stored quarter prints over the range `verify`
 * asks for. A mismatch starts the rollup over; a passing full check records `verified`.
 */
export function checked(
  src: Database,
  db: Database,
  hot: number,
  now: number,
  verify: Verify,
): Meta {
  const stored = readMeta(db)
  if (stored) {
    const full = verify === "full" || (verify === "due" && fullCheckDue(stored, now))
    const a = full ? stored.lo : Math.max(stored.lo, stored.hi - RECENT_MS)
    const want = storedPrints(db, a, stored.hi)
    const have = fingerprintByQuarter(src, a, stored.hi)
    if (samePrints(want, have)) {
      if (!full) return stored
      const verified = { ...stored, verified: now }
      touchMeta(db, verified, stored)
      return verified
    }
  }
  reset(db, hot)
  return { lo: hot, hi: hot }
}

function samePrints(a: QuarterPrint[], b: QuarterPrint[]): boolean {
  return (
    a.length === b.length &&
    a.every((p, i) => p.q === b[i]?.q && p.n === b[i]?.n && p.sig === b[i]?.sig)
  )
}
