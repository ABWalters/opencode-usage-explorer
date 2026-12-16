/** Plan limits copy: provider and window names, status lines, and the refresh line. */
import { problem, unavailable } from "../../model/capacity.ts"
import { span } from "../../model/duration.ts"
import { MINUTE } from "../../shared/time.ts"
import type { ErrorReason, ProviderCapacity, ProviderId, WindowKind } from "../../wire/capacity.ts"

export const NAMES: Record<ProviderId, string> = { claude: "Claude", codex: "Codex" }
export const SHORT: Record<WindowKind, string> = { "5h": "5h", week: "Wk" }
export const LABEL: Record<WindowKind, string> = { "5h": "5h", week: "Week" }
export const LONG: Record<WindowKind, string> = { "5h": "5-hour", week: "Weekly" }

/** "just now", "3m ago". */
export const ago = (ms: number) => (ms < MINUTE ? "just now" : `${span(ms)} ago`)

/**
 * The one phrase for old numbers: the refresh failed, so the figures are from the last good read.
 * `when` is that read's time (a clock time or an age); omitted when there was no good read.
 */
export const staleText = (when?: string) =>
  when === undefined ? "Couldn't refresh" : `Couldn't refresh · last updated ${when}`

export const UPDATING = "Updating…"
export const updatedText = (age: string) => `Updated ${age}`
export const REFRESH_LABEL = "Refresh plan limits"

/** Why a sign-in offers no limits at all: the text under the provider's name. */
const notOffered = (name: string) => `${name}'s sign-in method doesn't offer limits.`

/**
 * The text for a provider with no limits under this sign-in. `short` is the pill's word;
 * `text` is the strip's line.
 */
export function unavailableText(p: ProviderCapacity): { short: string; text: string } | undefined {
  const u = unavailable(p)
  if (!u) {
    return undefined
  }
  const name = NAMES[p.id]
  if (u.kind === "signed-out") {
    return { short: "not signed in", text: `Not available: not signed in to ${name}.` }
  }
  return { short: "not available", text: `Not available: ${notOffered(name)}` }
}

const PROBLEM: Record<ErrorReason, (name: string) => string> = {
  unsupported: (name) => `Not available: ${notOffered(name)}`,
  expired: (name) => `${name}'s sign-in expired; it renews on the next ${name} request.`,
  denied: (name) => `${name} refused the limits request.`,
  failed: () => "Couldn't read limits: the request failed.",
}

/** What to show for a provider whose read failed; `retry` says whether trying again can help. */
export function problemText(p: Extract<ProviderCapacity, { state: "error" }>): {
  text: string
  retry: boolean
} {
  const { reason, retry } = problem(p)
  return { text: PROBLEM[reason](NAMES[p.id]), retry }
}
