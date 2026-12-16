import type { LimitWindow, WindowKind } from "../../wire/capacity.ts"
import { finite, httpReason, oauthAccess, record } from "./shared.ts"
import type { Credential, Provider } from "./shared.ts"

const CODEX_USAGE_URL = "https://chatgpt.com/backend-api/wham/usage"
const METHODS = ["chatgpt-browser", "chatgpt-headless"]
// Windows are identified by length only: the slot they sit in is not reliable.
const KINDS = new Map<unknown, WindowKind>([
  [18_000, "5h"],
  [604_800, "week"],
])

function readWindow(value: unknown): LimitWindow | undefined {
  const window = record(value)
  const kind = KINDS.get(window?.limit_window_seconds)
  const used = finite(window?.used_percent)
  const reset = finite(window?.reset_at)
  if (!kind || used === undefined || reset === undefined || reset <= 0) {
    return undefined
  }
  return { kind, used: Math.min(100, Math.max(0, used)), resetsAt: reset * 1000 }
}

/** Team plans have no 5h window, so either slot may be null. Output: 5h first, then week. */
function parseCodexWindows(payload: unknown): Array<LimitWindow> {
  const limit = record(record(payload)?.rate_limit)
  const found = [limit?.primary_window, limit?.secondary_window].map(readWindow)
  return (["5h", "week"] as const).flatMap((kind) => {
    const window = found.find((w) => w?.kind === kind)
    return window ? [window] : []
  })
}

function jwtAccount(token: string): string | undefined {
  try {
    const encoded = token.split(".")[1]
    if (!encoded) {
      return undefined
    }
    const payload = record(JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")))
    const auth = record(payload?.["https://api.openai.com/auth"])
    return typeof auth?.chatgpt_account_id === "string" ? auth.chatgpt_account_id : undefined
  } catch {
    return undefined
  }
}

function accountOf(credential: Credential, token: string): string | undefined {
  const accountID = record(credential?.metadata)?.accountID
  return typeof accountID === "string" && accountID !== "" ? accountID : jwtAccount(token)
}

export const codexProvider: Provider = {
  id: "codex",
  integrationID: "openai",
  async fetch(credential, fetcher, signal) {
    const token = oauthAccess(credential, METHODS)
    const account = token === undefined ? undefined : accountOf(credential, token)
    if (token === undefined || account === undefined || account === "") {
      return { reason: "unsupported" }
    }
    const response = await fetcher(CODEX_USAGE_URL, {
      headers: {
        Authorization: `Bearer ${token}`,
        "chatgpt-account-id": account,
        Accept: "application/json",
      },
      signal,
      redirect: "error",
    })
    if (!response.ok) {
      return { reason: httpReason(response.status) }
    }
    const windows = parseCodexWindows(await response.json().catch(() => undefined))
    return windows.length > 0 ? { windows } : { reason: "failed" }
  },
}
