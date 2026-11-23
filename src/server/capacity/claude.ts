import type { LimitWindow, WindowKind } from "../../types.ts"
import { finite, httpReason, oauthAccess, type Provider, record } from "./shared.ts"

export const CLAUDE_USAGE_URL = "https://api.anthropic.com/api/oauth/usage"
const WINDOWS: [key: string, kind: WindowKind][] = [
  ["five_hour", "5h"],
  ["seven_day", "week"],
]
const MINUTE_MS = 60_000

function readWindow(value: unknown, kind: WindowKind): LimitWindow | undefined {
  const window = record(value)
  const used = finite(window?.utilization)
  const iso = window?.resets_at
  const resetsAt = typeof iso === "string" ? Date.parse(iso) : Number.NaN
  if (used === undefined || used < 0 || used > 100) return undefined
  if (!Number.isFinite(resetsAt) || resetsAt <= 0) return undefined
  // resets_at jitters by microseconds between reads; the minute identifies the window.
  return { kind, used, resetsAt: Math.round(resetsAt / MINUTE_MS) * MINUTE_MS }
}

/** Either window may be absent or invalid; it is then left out. Output: 5h first, then week. */
export function parseClaudeWindows(payload: unknown): LimitWindow[] {
  const body = record(payload)
  return WINDOWS.flatMap(([key, kind]) => {
    const window = readWindow(body?.[key], kind)
    return window ? [window] : []
  })
}

export const claudeProvider: Provider = {
  id: "claude",
  integrationID: "anthropic",
  async fetch(credential, fetcher, signal, now) {
    const token = oauthAccess(credential, ["claude-max"])
    if (token === undefined) return { reason: "unsupported" }
    // Refresh belongs to the auth plugin; an expired token here means it did not refresh.
    const expires = credential?.expires
    if (typeof expires === "number" && expires <= now) return { reason: "expired" }
    const response = await fetcher(CLAUDE_USAGE_URL, {
      headers: {
        Authorization: `Bearer ${token}`,
        "anthropic-beta": "oauth-2025-04-20",
        Accept: "application/json",
      },
      signal,
      redirect: "error",
    })
    if (!response.ok) return { reason: httpReason(response.status) }
    const windows = parseClaudeWindows(await response.json().catch(() => undefined))
    return windows.length > 0 ? { windows } : { reason: "failed" }
  },
}
