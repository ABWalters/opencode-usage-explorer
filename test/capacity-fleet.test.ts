import { describe, expect, test } from "bun:test"
import { createFleet } from "../src/fleet/fleet.ts"
import type { Capacity, ProviderCapacity } from "../src/wire/capacity.ts"
import { fakeSource, unavailable } from "./fleet-kit.ts"
import type { Fake } from "./fleet-kit.ts"

const win = { kind: "week", used: 40, resetsAt: 9_000 } as const
const claudeOk: ProviderCapacity = { id: "claude", state: "ok", windows: [win] }
const codexOk: ProviderCapacity = { id: "codex", state: "ok", windows: [win] }
const out = (id: "claude" | "codex"): ProviderCapacity => ({ id, state: "signed-out" })
const cap = (...providers: Array<ProviderCapacity>): Capacity => ({ now: 1, providers })

const local: Fake = { id: "sidecar", local: true }
const remote: Fake = { id: "ssh:host-b", name: "host-b" }
const names = (calls: Array<{ name: string }>) => calls.map((c) => c.name)

describe("capacity", () => {
  test("the local server answers alone when it reads both providers", async () => {
    const { source, calls } = fakeSource([
      { ...remote, capacity: cap(claudeOk, codexOk) },
      { ...local, capacity: cap(claudeOk, codexOk) },
    ])
    const data = await createFleet(source).capacity()
    expect(data).toEqual(cap(claudeOk, codexOk))
    expect(names(calls)).toEqual(["sidecar:capacity"])
  })

  test("a provider signed out locally is taken from the next machine that can read it", async () => {
    const { source, calls } = fakeSource([
      { ...remote, capacity: cap(claudeOk, codexOk) },
      { ...local, capacity: cap(out("claude"), codexOk) },
    ])
    const data = await createFleet(source).capacity(true)
    expect(data.providers).toEqual([claudeOk, codexOk])
    expect(names(calls)).toEqual(["sidecar:capacity", "ssh:host-b:capacity"])
    expect(calls.map((c) => c.input)).toEqual([{ force: true }, { force: true }])
  })

  test("signed out everywhere stays signed out", async () => {
    const { source } = fakeSource([
      { ...local, capacity: cap(out("claude"), codexOk) },
      { ...remote, capacity: cap(out("claude"), out("codex")) },
    ])
    expect((await createFleet(source).capacity()).providers).toEqual([out("claude"), codexOk])
  })

  test("a failed read is reported as is, not retried on another machine", async () => {
    const failed: ProviderCapacity = { id: "codex", state: "error", reason: "failed" }
    const { source, calls } = fakeSource([
      { ...local, capacity: cap(claudeOk, failed) },
      { ...remote, capacity: cap(claudeOk, codexOk) },
    ])
    expect((await createFleet(source).capacity()).providers).toEqual([claudeOk, failed])
    expect(names(calls)).toEqual(["sidecar:capacity"])
  })

  test("skips a server that rejects or is incompatible; rejects when none answers", async () => {
    const down: Fake = { ...local, capacity: { reject: unavailable } }
    const old: Fake = { ...remote, compatible: false, capacity: cap(claudeOk, codexOk) }
    const { source, calls } = fakeSource([down, old])
    await expect(createFleet(source).capacity()).rejects.toThrow("no usage rpc")
    expect(names(calls)).toEqual(["sidecar:capacity"])

    const second = fakeSource([down, { ...remote, capacity: cap(claudeOk, codexOk) }])
    expect((await createFleet(second.source).capacity()).providers).toEqual([claudeOk, codexOk])
  })
})
