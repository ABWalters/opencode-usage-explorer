/** Plan limits ring copy: the tooltip's stale note and the accessible name. */
import { pad } from "../../model/dates.ts"
import type { RingReading } from "../../model/ring.ts"
import { staleText } from "./capacity.ts"

/** The tooltip's note when the numbers are old: the local time of the last good read, if any. */
export function staleNote(readAt: number | undefined): string {
  if (readAt === undefined) {
    return staleText()
  }
  const at = new Date(readAt)
  return staleText(`${pad(at.getHours())}:${pad(at.getMinutes())}`)
}

/** The ring's accessible name. */
export function describeRing(r: RingReading): string {
  if (r.tone === "loading") {
    return "Plan limits, loading"
  }
  if (r.tone === "stale") {
    return "Plan limits, refresh failed"
  }
  if (r.tone === "error" || r.used === undefined) {
    return "Plan limits, unavailable"
  }
  if (r.tone === "reached") {
    return "Plan limits, limit reached"
  }
  return `Plan limits, ${Math.round(r.used)}% used in the tightest window`
}
