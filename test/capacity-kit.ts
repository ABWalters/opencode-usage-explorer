import { createCapacity } from "../src/server/capacity/read.ts"
import type { ConnectionApi } from "../src/server/capacity/read.ts"
import type { Capacity, ErrorReason, LimitWindow, ProviderCapacity } from "../src/wire/capacity.ts"
import { HOUR } from "../src/shared/time.ts"

// Fake logins and account ids: none of them may appear in any result.
export const SECRETS = ["codex-secret-token", "acct-secret-123", "claude-secret-token"]
export const T0 = Date.parse("2026-11-23T12:00:00Z")
export const codex = {
  type: "oauth",
  methodID: "chatgpt-browser",
  access: "codex-secret-token",
  metadata: { accountID: "acct-secret-123" },
}
export const claude = {
  type: "oauth",
  methodID: "claude-max",
  access: "claude-secret-token",
  expires: T0 + HOUR,
}
export const fiveH = { limit_window_seconds: 18_000, used_percent: 20, reset_at: 1_800_000_000 }
export const week = { limit_window_seconds: 604_800, used_percent: 35, reset_at: 1_800_500_000 }
export const codexBody = { rate_limit: { primary_window: fiveH, secondary_window: week } }
export const claudeBody = {
  five_hour: { utilization: 12.5, resets_at: "2026-11-23T17:00:00.123456+00:00" },
  seven_day: { utilization: 56, resets_at: "2026-11-30T14:00:00.072555+00:00" },
}
export const fiveHOut: LimitWindow = { kind: "5h", used: 20, resetsAt: 1_800_000_000_000 }
export const weekOut: LimitWindow = { kind: "week", used: 35, resetsAt: 1_800_500_000_000 }
export const claudeFiveOut: LimitWindow = {
  kind: "5h",
  used: 12.5,
  resetsAt: Date.parse("2026-11-23T17:00:00Z"),
}
export const claudeWeekOut: LimitWindow = {
  kind: "week",
  used: 56,
  resetsAt: Date.parse("2026-11-30T14:00:00Z"),
}

export type Call = { url: string; headers: Headers; redirect?: RequestRedirect }
export const isCodex = (url: string) => url.includes("chatgpt.com")
export const okRoute = (url: string) => Response.json(isCodex(url) ? codexBody : claudeBody)

export function harness(route: (url: string) => Response | Promise<Response> = okRoute) {
  const state = {
    now: T0,
    active: { openai: { id: "codex-1" }, anthropic: { id: "claude-1" } } as Record<string, unknown>,
    creds: { "codex-1": codex, "claude-1": claude } as Record<string, unknown>,
    calls: [] as Array<Call>,
  }
  const connection: ConnectionApi = {
    active: async (integration) => state.active[integration],
    resolve: async (conn) => state.creds[(conn as { id: string }).id],
  }
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    state.calls.push({
      url: String(url),
      headers: new Headers(init?.headers),
      redirect: init?.redirect,
    })
    return route(String(url))
  }) as typeof fetch
  const capacity = createCapacity({ connection, fetch: fetcher, now: () => state.now })
  return { state, connection, read: (force = false) => capacity.read({ force }) }
}

export const provider = (cap: Capacity, id: string) => cap.providers.find((p) => p.id === id)
export const failure = (reason: ErrorReason): ProviderCapacity => ({
  id: "codex",
  state: "error",
  reason,
})
