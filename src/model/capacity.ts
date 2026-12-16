import type { Capacity, ErrorReason, LimitWindow, ProviderCapacity } from "../wire/capacity.ts"
import { DAY } from "../shared/time.ts"

/** From this share of a window used, the limit counts as near. */
const NEAR = 80
type Tone = "ok" | "near" | "reached"
/** The pill's overall state: the worst of the providers, or old / unreadable data. */
export type PillTone = Tone | "stale" | "error"

export const toneOf = (used: number): Tone =>
  used >= 100 ? "reached" : used >= NEAR ? "near" : "ok"

/** Local clock time of a reset, with the weekday when it is a day or more away. */
export function clock(at: number, now: number): string {
  const time = new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
  return at - now >= DAY
    ? `${new Date(at).toLocaleDateString([], { weekday: "short" })} ${time}`
    : time
}

/** The window closest to its limit. */
export const tightest = (windows: Array<LimitWindow>): LimitWindow | undefined =>
  windows.reduce<LimitWindow | undefined>((a, w) => (!a || w.used > a.used ? w : a), undefined)

export const okWindows = (p: ProviderCapacity): Array<LimitWindow> =>
  p.state === "ok" ? p.windows : []

/** The state the pill signals: old numbers, nothing readable, or the most urgent window. */
export function overall(providers: Array<ProviderCapacity>, stale: boolean): PillTone {
  if (stale) {
    return "stale"
  }
  if (!providers.some((p) => p.state === "ok")) {
    return "error"
  }
  const tones = providers.flatMap((p) => okWindows(p).map((w) => toneOf(w.used)))
  return tones.includes("reached") ? "reached" : tones.includes("near") ? "near" : "ok"
}

/**
 * Why a provider has no limits at all under this sign-in, so it is shown disabled, not as an
 * error. Undefined when the provider can still be read (or read again).
 */
export function unavailable(
  p: ProviderCapacity,
): { kind: "signed-out" | "unsupported" } | undefined {
  if (p.state === "signed-out") {
    return { kind: "signed-out" }
  }
  if (p.state === "error" && p.reason === "unsupported") {
    return { kind: "unsupported" }
  }
  return undefined
}

/** Why a failed read failed, and whether trying again can help (never for "unsupported"). */
export function problem(p: Extract<ProviderCapacity, { state: "error" }>): {
  reason: ErrorReason
  retry: boolean
} {
  return { reason: p.reason, retry: p.reason !== "unsupported" }
}

/** Both providers as unreadable, for a call that failed before any data arrived. */
export const unreadable = (): Capacity["providers"] =>
  (["claude", "codex"] as const).map((id) => ({ id, state: "error", reason: "failed" }))
