import { describe, expect, test } from "bun:test"
import { createFleet } from "../src/fleet/fleet.ts"
import { type Fake, fakeSource, methodMissing, slice, totalsOf, unavailable } from "./fleet-kit.ts"

const hostA: Fake = {
  id: "sidecar",
  local: true,
  info: { host: "host-a", dbKey: "a" },
  totals: totalsOf(["x/one"], [slice(0, 10, 5)]),
}
const hostB: Fake = {
  id: "ssh:host-b",
  name: "host-b",
  info: { host: "host-b", dbKey: "b" },
  totals: totalsOf(["x/one"], [slice(0, 20, 7)]),
}

describe("machines", () => {
  test("the local server comes first, then the rest in list order", async () => {
    const { source } = fakeSource([hostB, hostA])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true },
      { server: "ssh:host-b", name: "host-b", online: true },
    ])
  })

  test("a server on the same database as an earlier machine is dropped", async () => {
    const copy: Fake = {
      ...hostB,
      id: "ssh:copy",
      name: "copy",
      info: { host: "copy", dbKey: "a" },
    }
    const { source } = fakeSource([hostA, copy])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true },
    ])
  })

  test("an offline machine is kept even when its database matches another", async () => {
    const copy: Fake = { ...hostB, id: "ssh:copy", info: { reject: unavailable } }
    const { source } = fakeSource([hostA, copy])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true },
      { server: "ssh:copy", name: "host-b", online: false, reason: "no usage rpc" },
    ])
  })

  test("a server whose rpc rejects is offline with the reason, the rest still answer", async () => {
    const down: Fake = { ...hostB, info: { reject: unavailable } }
    const { source } = fakeSource([hostA, down])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true },
      { server: "ssh:host-b", name: "host-b", online: false, reason: "no usage rpc" },
    ])
  })

  test("a missing or incompatible server is offline without any rpc call", async () => {
    const old: Fake = { ...hostB, id: "old", name: "Old", compatible: false }
    const { source, calls, set } = fakeSource([hostA, hostB, old])
    set("ssh:host-b", undefined)
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true },
      { server: "ssh:host-b", name: "ssh:host-b", online: false, reason: "not connected" },
      { server: "old", name: "Old", online: false, reason: "incompatible version" },
    ])
    expect(calls.filter((c) => c.name.startsWith("old:"))).toEqual([])
  })

  test("a server without `info` is an online legacy machine under the server's name", async () => {
    const legacy: Fake = { ...hostB, info: { reject: methodMissing } }
    const { source } = fakeSource([hostA, legacy])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true },
      { server: "ssh:host-b", name: "host-b", online: true },
    ])
  })

  test("two legacy servers are two machines, not one", async () => {
    const a: Fake = { ...hostB, id: "a", info: { reject: methodMissing } }
    const b: Fake = { ...hostB, id: "b", info: { reject: methodMissing } }
    const machines = await createFleet(fakeSource([a, b]).source).machines()
    expect(machines.map((m) => m.server)).toEqual(["a", "b"])
  })

  test("probing never asks for totals", async () => {
    const { source, calls } = fakeSource([hostA, hostB])
    await createFleet(source).machines()
    expect(calls.filter((c) => c.name.endsWith(":totals"))).toEqual([])
  })
})

describe("defaultServer", () => {
  test("the local server", () => {
    const { source } = fakeSource([hostB, hostA])
    expect(createFleet(source).defaultServer()).toBe("sidecar")
  })

  test("the first listed server when none is local", () => {
    const { source } = fakeSource([hostB, { ...hostA, local: false }])
    expect(createFleet(source).defaultServer()).toBe("ssh:host-b")
  })

  test("a local server that is offline now is still the default", () => {
    const { source, set } = fakeSource([hostA, hostB])
    const api = createFleet(source)
    expect(api.defaultServer()).toBe("sidecar")
    set("sidecar", undefined)
    expect(api.defaultServer()).toBe("sidecar")
  })

  test("undefined when no server is listed", () => {
    expect(createFleet(fakeSource([]).source).defaultServer()).toBeUndefined()
  })
})
