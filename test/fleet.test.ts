import { describe, expect, test } from "bun:test"
import { createFleet } from "../src/fleet/fleet.ts"
import { CONTRACT_VERSION } from "../src/wire/info.ts"
import { fakeSource, hostA, hostB, methodMissing, unavailable } from "./fleet-kit.ts"
import type { Fake } from "./fleet-kit.ts"

const UPDATE = "Update Usage Explorer on this machine"

describe("machines", () => {
  test("the local server comes first, then the rest in list order", async () => {
    const { source } = fakeSource([hostB, hostA])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
      { server: "ssh:host-b", name: "host-b", online: true, fillApiPricing: false },
    ])
  })

  test("a server on the same database as an earlier machine is dropped", async () => {
    const copy: Fake = {
      ...hostB,
      id: "ssh:copy",
      name: "copy",
      info: {
        host: "copy",
        dbKey: "a",
        contractVersion: CONTRACT_VERSION,
        fillApiPricing: false,
      },
    }
    const { source } = fakeSource([hostA, copy])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
    ])
  })

  test("an offline machine is kept even when its database matches another", async () => {
    const copy: Fake = { ...hostB, id: "ssh:copy", info: { reject: unavailable } }
    const { source } = fakeSource([hostA, copy])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
      { server: "ssh:copy", name: "host-b", online: false, reason: "no usage rpc" },
    ])
  })

  test("a server whose rpc rejects is offline with the reason, the rest still answer", async () => {
    const down: Fake = { ...hostB, info: { reject: unavailable } }
    const { source } = fakeSource([hostA, down])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
      { server: "ssh:host-b", name: "host-b", online: false, reason: "no usage rpc" },
    ])
  })

  test("a missing or incompatible server is offline without any rpc call", async () => {
    const old: Fake = { ...hostB, id: "old", name: "Old", compatible: false }
    const { source, calls, set } = fakeSource([hostA, hostB, old])
    set("ssh:host-b", undefined)
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
      { server: "ssh:host-b", name: "ssh:host-b", online: false, reason: "not connected" },
      { server: "old", name: "Old", online: false, reason: "incompatible version" },
    ])
    expect(calls.filter((c) => c.name.startsWith("old:"))).toEqual([])
  })

  test("a server without `info` is offline with the update reason", async () => {
    const old: Fake = { ...hostB, info: { reject: methodMissing } }
    const { source } = fakeSource([hostA, old])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
      { server: "ssh:host-b", name: "host-b", online: false, reason: UPDATE },
    ])
  })

  test("a server with another contract version is offline with the update reason", async () => {
    const other: Fake = {
      ...hostB,
      info: {
        host: "host-b",
        dbKey: "b",
        contractVersion: CONTRACT_VERSION + 1,
        fillApiPricing: false,
      },
    }
    const { source } = fakeSource([hostA, other])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
      { server: "ssh:host-b", name: "host-b", online: false, reason: UPDATE },
    ])
  })

  test("a server at the same contract version works", async () => {
    const { source } = fakeSource([hostA, hostB])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
      { server: "ssh:host-b", name: "host-b", online: true, fillApiPricing: false },
    ])
  })

  test("preserves each compatible machine's API pricing opt-in", async () => {
    const enabled: Fake = {
      ...hostB,
      info: {
        host: "host-b",
        dbKey: "b",
        contractVersion: CONTRACT_VERSION,
        fillApiPricing: true,
      },
    }
    const { source } = fakeSource([hostA, enabled])
    expect(await createFleet(source).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
      { server: "ssh:host-b", name: "host-b", online: true, fillApiPricing: true },
    ])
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
