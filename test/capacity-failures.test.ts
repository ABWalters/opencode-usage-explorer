import { describe, expect, test } from "bun:test"
import {
  claudeFiveOut,
  claudeWeekOut,
  failure,
  harness,
  isCodex,
  okRoute,
  provider,
} from "./capacity-kit.ts"

describe("signed-out, failures and isolation", () => {
  test("no active connection means signed out for both", async () => {
    const h = harness()
    h.state.active.openai = undefined
    h.state.active.anthropic = undefined
    const cap = await h.read()
    expect(cap.providers).toEqual([
      { id: "claude", state: "signed-out" },
      { id: "codex", state: "signed-out" },
    ])
    expect(h.state.calls).toHaveLength(0)
  })

  test.each([
    ["401 is denied", () => new Response("", { status: 401 }), "denied"],
    ["403 is denied", () => new Response("", { status: 403 }), "denied"],
    ["500 is failed", () => new Response("", { status: 500 }), "failed"],
    ["an empty body is failed", () => Response.json({ rate_limit: {} }), "failed"],
    ["a non-JSON body is failed", () => new Response("<html>"), "failed"],
  ] as const)("Codex: %s", async (_, respond, reason) => {
    const h = harness((url) => (isCodex(url) ? respond() : okRoute(url)))
    expect(provider(await h.read(), "codex")).toEqual(failure(reason))
  })

  test("one provider failing leaves the other intact", async () => {
    const h = harness((url) => {
      if (isCodex(url)) {
        throw new Error("network down")
      }
      return okRoute(url)
    })
    const cap = await h.read()
    expect(provider(cap, "codex")).toEqual(failure("failed"))
    expect(provider(cap, "claude")).toEqual({
      id: "claude",
      state: "ok",
      windows: [claudeFiveOut, claudeWeekOut],
    })
  })
})
