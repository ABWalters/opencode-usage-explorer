import type { ProviderCapacity } from "../wire/capacity.ts"
import { okWindows, overall, tightest } from "./capacity.ts"
import type { PillTone } from "./capacity.ts"

/** What the ring shows: its tone, and the share used by the tightest window across providers. */
type RingTone = PillTone | "loading"
export type RingReading = { tone: RingTone; used?: number }

/**
 * The ring's reading. Nothing read yet is `loading`; otherwise the worst state across providers
 * (old data is `stale`, nothing readable is `error`) and the tightest window's share.
 */
export function readingOf(
  providers: Array<ProviderCapacity> | undefined,
  stale: boolean,
): RingReading {
  if (!providers) {
    return { tone: "loading" }
  }
  const window = tightest(providers.flatMap(okWindows))
  return { tone: overall(providers, stale), used: window?.used }
}

/** Whether the ring draws an arc: only for readable tones with a share to show. */
export const hasArc = (r: RingReading): boolean =>
  ["ok", "near", "reached"].includes(r.tone) && (r.used ?? 0) > 0

/** The arc's share of the ring, capped at the whole ring. */
export const arcShare = (r: RingReading): number => Math.min(100, Math.max(0, r.used ?? 0))
