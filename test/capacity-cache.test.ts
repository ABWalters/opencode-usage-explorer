import { describe, expect, test } from "bun:test"
import { registerUsage } from "../src/server/rpc.ts"
import type { ServerContext } from "../src/server/rpc.ts"
import type { Capacity } from "../src/wire/capacity.ts"
import {
  claude,
  claudeFiveOut,
  claudeWeekOut,
  codex,
  harness,
  isCodex,
  okRoute,
  SECRETS,
  T0,
} from "./capacity-kit.ts"
import { HOUR } from "../src/shared/time.ts"

describe("cache and force", () => {
  test("a read within 60 s is cached, and a read after it is fetched again", async () => {
    const h = harness()
    await h.read()
    h.state.now = T0 + 59_000
    await h.read()
    expect(h.state.calls).toHaveLength(2)
    h.state.now = T0 + 61_000
    await h.read()
    expect(h.state.calls).toHaveLength(4)
  })

  test("concurrent reads share one request per provider", async () => {
    const h = harness()
    const [a, b] = await Promise.all([h.read(), h.read()])
    expect(a).toEqual(b)
    expect(h.state.calls).toHaveLength(2)
  })

  test("force skips the cache but not within 10 s of the last upstream read", async () => {
    const h = harness()
    const first = await h.read()
    h.state.now = T0 + 5_000
    expect(await h.read(true)).toEqual({ ...first, now: T0 + 5_000 })
    expect(h.state.calls).toHaveLength(2)
    h.state.now = T0 + 11_000
    await h.read(true)
    expect(h.state.calls).toHaveLength(4)
  })

  test("a changed connection id invalidates that provider's cache only", async () => {
    const h = harness()
    await h.read()
    h.state.active.openai = { id: "codex-2" }
    h.state.creds["codex-2"] = { ...codex, metadata: { accountID: "acct-other" } }
    await h.read()
    const codexCalls = h.state.calls.filter((c) => isCodex(c.url))
    expect(codexCalls).toHaveLength(2)
    expect(codexCalls[1]?.headers.get("chatgpt-account-id")).toBe("acct-other")
    expect(h.state.calls).toHaveLength(3)
  })
})

describe("wiring through registerUsage", () => {
  test("the capacity handler returns both providers and no secrets", async () => {
    const h = harness()
    // registerUsage has no clock option, so this read uses the real one.
    h.state.creds["claude-1"] = { ...claude, expires: Date.now() + HOUR }
    const handlers: Record<string, (input: unknown) => unknown> = {}
    const ctx = {
      model: { list: async () => [] },
      integration: { connection: h.connection },
      rpc: {
        register: async (_def: unknown, map: Record<string, (input: unknown) => unknown>) => {
          Object.assign(handlers, map)
          return { dispose() {} }
        },
      },
    } as unknown as ServerContext
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      h.state.calls.push({
        url: String(url),
        headers: new Headers(init?.headers),
        redirect: init?.redirect,
      })
      return okRoute(String(url))
    }) as typeof fetch
    try {
      await registerUsage(ctx)
      const cap = (await handlers.capacity?.({})) as Capacity
      expect(cap.providers.map((p) => p.id)).toEqual(["claude", "codex"])
      expect(cap.providers[0]).toEqual({
        id: "claude",
        state: "ok",
        windows: [claudeFiveOut, claudeWeekOut],
      })
      const text = JSON.stringify(cap)
      for (const secret of SECRETS) {
        expect(text).not.toContain(secret)
      }
    } finally {
      globalThis.fetch = realFetch
    }
  })
})
