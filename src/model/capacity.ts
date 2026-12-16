import type {
  Capacity,
  ErrorReason,
  LimitWindow,
  ProviderCapacity,
  ProviderId,
  WindowKind,
} from "../types.ts"
import { DAY, HOUR, MINUTE } from "../shared/time.ts"

/** From this share of a window used, the limit counts as near. */
export const NEAR = 80
export type Tone = "ok" | "near" | "reached"
/** The pill's overall state: the worst of the providers, or old / unreadable data. */
export type PillTone = Tone | "stale" | "error"

export const toneOf = (used: number): Tone =>
  used >= 100 ? "reached" : used >= NEAR ? "near" : "ok"

export const NAMES: Record<ProviderId, string> = { claude: "Claude", codex: "Codex" }
export const SHORT: Record<WindowKind, string> = { "5h": "5h", week: "Wk" }
export const LABEL: Record<WindowKind, string> = { "5h": "5h", week: "Week" }
export const LONG: Record<WindowKind, string> = { "5h": "5-hour", week: "Weekly" }

/** A span in ms as `47m`, `3h 12m` or `3d 4h`; under a minute is `<1m`. */
export function span(ms: number): string {
  const min = Math.round(ms / MINUTE)
  if (ms < MINUTE / 2) return "<1m"
  if (min < 60) return `${min}m`
  if (ms < DAY) return min % 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min / 60}h`
  return `${Math.floor(ms / DAY)}d ${Math.round((ms % DAY) / HOUR)}h`
}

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

/** "just now", "3m ago". */
export const ago = (ms: number) => (ms < MINUTE ? "just now" : `${span(ms)} ago`)

/** The window closest to its limit. */
export const tightest = (windows: LimitWindow[]): LimitWindow | undefined =>
  windows.reduce<LimitWindow | undefined>((a, w) => (!a || w.used > a.used ? w : a), undefined)

export const okWindows = (p: ProviderCapacity): LimitWindow[] => (p.state === "ok" ? p.windows : [])

/** The state the pill signals: old numbers, nothing readable, or the most urgent window. */
export function overall(providers: ProviderCapacity[], stale: boolean): PillTone {
  if (stale) return "stale"
  if (!providers.some((p) => p.state === "ok")) return "error"
  const tones = providers.flatMap((p) => okWindows(p).map((w) => toneOf(w.used)))
  return tones.includes("reached") ? "reached" : tones.includes("near") ? "near" : "ok"
}

/** Why a sign-in offers no limits at all: the text under the provider's name. */
const notOffered = (name: string) => `${name}'s sign-in method doesn't offer limits.`

/**
 * A provider that has no limits under this sign-in, and so is shown disabled, not as an error.
 * `short` is the pill's word; `text` is the strip's line.
 */
export function unavailable(p: ProviderCapacity): { short: string; text: string } | undefined {
  const name = NAMES[p.id]
  if (p.state === "signed-out") {
    return { short: "not signed in", text: `Not available: not signed in to ${name}.` }
  }
  if (p.state === "error" && p.reason === "unsupported") {
    return { short: "not available", text: `Not available: ${notOffered(name)}` }
  }
  return undefined
}

/** What to show for a provider whose read failed; `retry` says whether trying again can help. */
export function problem(p: Extract<ProviderCapacity, { state: "error" }>): {
  text: string
  retry: boolean
} {
  const name = NAMES[p.id]
  const texts: Record<ErrorReason, [text: string, retry: boolean]> = {
    unsupported: [`Not available: ${notOffered(name)}`, false],
    expired: [`${name}'s sign-in expired; it renews on the next ${name} request.`, true],
    denied: [`${name} refused the limits request.`, true],
    failed: ["Couldn't read limits: the request failed.", true],
  }
  const [text, retry] = texts[p.reason]
  return { text, retry }
}

/** Both providers as unreadable, for a call that failed before any data arrived. */
export const unreadable = (): Capacity["providers"] =>
  (["claude", "codex"] as const).map((id) => ({ id, state: "error", reason: "failed" }))
