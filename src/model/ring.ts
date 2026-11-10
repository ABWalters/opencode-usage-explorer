import type { ProviderCapacity } from "../types.ts"
import { okWindows, overall, type PillTone, tightest } from "./capacity.ts"

/** What the ring shows: its tone, and the share used by the tightest window across providers. */
export type RingTone = PillTone | "loading"
export type RingReading = { tone: RingTone; used?: number }

/**
 * The ring's reading. Nothing read yet is `loading`; otherwise the worst state across providers
 * (old data is `stale`, nothing readable is `error`) and the tightest window's share.
 */
export function readingOf(providers: ProviderCapacity[] | undefined, stale: boolean): RingReading {
  if (!providers) return { tone: "loading" }
  const window = tightest(providers.flatMap(okWindows))
  return { tone: overall(providers, stale), used: window?.used }
}

/** Whether the ring draws an arc: only for readable tones with a share to show. */
export const hasArc = (r: RingReading): boolean =>
  ["ok", "near", "reached"].includes(r.tone) && (r.used ?? 0) > 0

/** The arc's share of the ring, capped at the whole ring. */
export const arcShare = (r: RingReading): number => Math.min(100, Math.max(0, r.used ?? 0))

const two = (n: number) => String(n).padStart(2, "0")

/** The tooltip's note when the numbers are old: the failed refresh, and the local time of the last
 * good read (omitted when there was none). */
export function staleNote(readAt: number | undefined): string {
  if (readAt === undefined) return "Couldn't refresh"
  const at = new Date(readAt)
  return `Couldn't refresh · last updated ${two(at.getHours())}:${two(at.getMinutes())}`
}

/** The ring's accessible name. */
export function describeRing(r: RingReading): string {
  if (r.tone === "loading") return "Plan limits, loading"
  if (r.tone === "stale") return "Plan limits, refresh failed"
  if (r.tone === "error" || r.used === undefined) return "Plan limits, unavailable"
  if (r.tone === "reached") return "Plan limits, limit reached"
  return `Plan limits, ${Math.round(r.used)}% used in the tightest window`
}
