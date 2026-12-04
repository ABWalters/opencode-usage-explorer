import { describe, expect, test } from "bun:test"
import {
  claude,
  claudeBody,
  claudeFiveOut,
  claudeWeekOut,
  codexBody,
  failure,
  fiveH,
  fiveHOut,
  harness,
  isCodex,
  provider,
  T0,
  week,
  weekOut,
} from "./capacity-kit.ts"

describe("Codex", () => {
  test.each([
    ["5h in primary, week in secondary", codexBody, [fiveHOut, weekOut]],
    [
      "week in primary, 5h in secondary",
      { rate_limit: { primary_window: week, secondary_window: fiveH } },
      [fiveHOut, weekOut],
    ],
    [
      "Team plan: week only, secondary null",
      { rate_limit: { primary_window: week, secondary_window: null } },
      [weekOut],
    ],
  ])("reads windows by length (%s)", async (_, body, windows) => {
    const h = harness(() => Response.json(body))
    const cap = await h.read()
    expect(provider(cap, "codex")).toEqual({ id: "codex", state: "ok", windows })
  })

  test("sends the account headers once and refuses redirects", async () => {
    const h = harness()
    await h.read()
    const call = h.state.calls.find((c) => isCodex(c.url))
    expect(call?.url).toBe("https://chatgpt.com/backend-api/wham/usage")
    expect(call?.headers.get("authorization")).toBe("Bearer codex-secret-token")
    expect(call?.headers.get("chatgpt-account-id")).toBe("acct-secret-123")
    expect(call?.redirect).toBe("error")
  })

  test("takes the account from the JWT when the credential has no metadata", async () => {
    const payload = Buffer.from(
      JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-jwt" } }),
    ).toString("base64url")
    const h = harness()
    h.state.creds["codex-1"] = {
      type: "oauth",
      methodID: "chatgpt-headless",
      access: `h.${payload}.s`,
    }
    await h.read()
    expect(h.state.calls.find((c) => isCodex(c.url))?.headers.get("chatgpt-account-id")).toBe(
      "acct-jwt",
    )
  })

  test("token sharing and other credentials are unsupported without a request", async () => {
    const h = harness()
    h.state.creds["codex-1"] = {
      type: "oauth",
      methodID: "chatgpt-token-sharing",
      access: "codex-secret-token",
    }
    expect(provider(await h.read(), "codex")).toEqual(failure("unsupported"))
    h.state.creds["codex-1"] = { type: "key", key: "codex-secret-token" }
    expect(provider(await h.read(true), "codex")).toEqual(failure("unsupported"))
    expect(h.state.calls.filter((c) => isCodex(c.url))).toHaveLength(0)
  })
})

describe("Claude", () => {
  test("reads both windows, rounding the reset to the minute", async () => {
    const cap = await harness().read()
    expect(provider(cap, "claude")).toEqual({
      id: "claude",
      state: "ok",
      windows: [claudeFiveOut, claudeWeekOut],
    })
  })

  test("leaves out a null five_hour window", async () => {
    const h = harness(() => Response.json({ ...claudeBody, five_hour: null }))
    expect(provider(await h.read(), "claude")).toEqual({
      id: "claude",
      state: "ok",
      windows: [claudeWeekOut],
    })
  })

  test("sends the OAuth beta header once", async () => {
    const h = harness()
    await h.read()
    const call = h.state.calls.find((c) => !isCodex(c.url))
    expect(call?.url).toBe("https://api.anthropic.com/api/oauth/usage")
    expect(call?.headers.get("authorization")).toBe("Bearer claude-secret-token")
    expect(call?.headers.get("anthropic-beta")).toBe("oauth-2025-04-20")
    expect(call?.redirect).toBe("error")
  })

  test("an expired token is reported without a request", async () => {
    const h = harness()
    h.state.creds["claude-1"] = { ...claude, expires: T0 }
    expect(provider(await h.read(), "claude")).toEqual({
      id: "claude",
      state: "error",
      reason: "expired",
    })
    expect(h.state.calls.filter((c) => !isCodex(c.url))).toHaveLength(0)
  })
})
