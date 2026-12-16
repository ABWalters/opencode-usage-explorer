import type { ErrorReason, LimitWindow, ProviderId } from "../../wire/capacity.ts"

export type Credential = Record<string, unknown> | undefined

/** A provider's answer: its windows, or why there are none. */
type Fetched = { windows: Array<LimitWindow> } | { reason: ErrorReason }

/** One subscription provider: the host integration that holds its login, and how to read it. */
export type Provider = {
  id: ProviderId
  integrationID: string
  fetch(
    credential: Credential,
    fetcher: typeof fetch,
    signal: AbortSignal,
    now: number,
  ): Promise<Fetched>
}

export function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/** A finite number, or undefined for anything else (strings, NaN, infinities). */
export function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

/** The access token of an OAuth credential made by one of `methods`; anything else is undefined. */
export function oauthAccess(credential: Credential, methods: ReadonlyArray<string>) {
  if (credential?.type !== "oauth" || typeof credential.methodID !== "string") {
    return undefined
  }
  if (!methods.includes(credential.methodID)) {
    return undefined
  }
  const access = credential.access
  return typeof access === "string" && access !== "" ? access : undefined
}

/** 401 and 403 mean the login is refused; any other non-ok status is a failed request. */
export function httpReason(status: number): ErrorReason {
  return status === 401 || status === 403 ? "denied" : "failed"
}
