import { describe, expect, test } from "bun:test"
import { createFleet } from "../src/fleet/fleet.ts"
import type { SessionSummary, SessionsData } from "../src/types.ts"
import { type Fake, fakeSource, methodMissing, slice, totalsOf, unavailable } from "./fleet-kit.ts"

const hostA: Fake = {
  id: "sidecar",
  local: true,
  info: { host: "host-a", dbKey: "a" },
  totals: totalsOf(["x/one"], [slice(0, 10, 5)]),
}
const hostBTotals = totalsOf(["x/one"], [slice(0, 20, 7)])
const hostBSessions: SessionsData = {
  sessions: [],
  total: { tokens: 0, cost: 0 },
  complete: true,
}
const hostBSession: SessionSummary = {
  id: "ses_1",
  title: "t",
  models: [],
  detail: null,
  days: [],
}
const hostB: Fake = {
  id: "ssh:host-b",
  name: "host-b",
  info: { host: "host-b", dbKey: "b" },
  totals: hostBTotals,
  sessions: hostBSessions,
  session: hostBSession,
}

const callsTo = (calls: { name: string }[], server: string) =>
  calls.filter((c) => c.name.startsWith(`${server}:`))

describe("totals", () => {
  test("asks only the chosen server, never the others", async () => {
    const { source, calls } = fakeSource([hostA, hostB])
    const data = await createFleet(source).totals("ssh:host-b", "UTC")
    expect(data).toEqual(hostBTotals)
    expect(callsTo(calls, "sidecar")).toEqual([])
    expect(calls.map((c) => c.name)).toEqual(["ssh:host-b:totals"])
  })

  test("sends the time zone and the clock reading", async () => {
    const { source, calls } = fakeSource([hostA])
    await createFleet(source, () => 1000).totals("sidecar", "Europe/Berlin")
    expect(calls.map((c) => c.input)).toEqual([{ tz: "Europe/Berlin", now: 1000 }])
  })

  test("a strict legacy server gets `totals` again without `now`", async () => {
    const strict: Fake = { ...hostB, info: { reject: methodMissing }, strictTotals: true }
    const { source, calls } = fakeSource([strict])
    const data = await createFleet(source, () => 1000).totals("ssh:host-b", "UTC")
    expect(data).toEqual(hostBTotals)
    expect(calls.map((c) => c.input)).toEqual([{ tz: "UTC", now: 1000 }, { tz: "UTC" }])
  })

  test("a host rejection reaches the GUI as an Error with its message", async () => {
    const down: Fake = { ...hostB, totals: { reject: unavailable } }
    const { source } = fakeSource([down])
    await expect(createFleet(source).totals("ssh:host-b", "UTC")).rejects.toThrow("no usage rpc")
  })

  test("an offline or incompatible machine is not asked at all", async () => {
    const old: Fake = { ...hostB, id: "old", compatible: false }
    const { source, calls, set } = fakeSource([hostA, old])
    const api = createFleet(source)
    await expect(api.totals("old", "UTC")).rejects.toThrow("That machine is offline")
    set("sidecar", undefined)
    await expect(api.totals("sidecar", "UTC")).rejects.toThrow("That machine is offline")
    expect(calls).toEqual([])
  })
})

describe("sessions and session", () => {
  const req = { from: 0, to: 1, models: [], limit: 10 }

  test("sessions goes to the named server only", async () => {
    const { source, calls } = fakeSource([hostA, hostB])
    const data = await createFleet(source).sessions("ssh:host-b", req)
    expect(data).toEqual(hostBSessions)
    expect(calls.map((c) => c.name)).toEqual(["ssh:host-b:sessions"])
    expect(calls[0].input).toEqual(req)
  })

  test("session goes to the named server with the plain id", async () => {
    const { source, calls } = fakeSource([hostA, hostB])
    const data = await createFleet(source).session("ssh:host-b", { id: "ses_1", models: [] })
    expect(data).toEqual(hostBSession)
    expect(calls.map((c) => c.name)).toEqual(["ssh:host-b:session"])
    expect(calls[0].input).toEqual({ id: "ses_1", models: [] })
  })

  test("both reject an offline machine and pass host rejections through as Errors", async () => {
    const down: Fake = {
      ...hostB,
      sessions: { reject: unavailable },
      session: { reject: unavailable },
    }
    const { source } = fakeSource([down])
    const api = createFleet(source)
    await expect(api.sessions("ssh:host-b", req)).rejects.toThrow("no usage rpc")
    await expect(api.session("ssh:host-b", { id: "x", models: [] })).rejects.toThrow(
      "no usage rpc",
    )
    await expect(api.sessions("ghost", req)).rejects.toThrow("That machine is offline")
  })
})

describe("toolCalls and toolCallList", () => {
  const breakdown = { id: "root", calls: 0, tools: [], hint: null }
  const page = { total: 0, calls: [] }
  const list = { id: "root", sort: "slowest" as const, offset: 0, limit: 10 }

  test("each asks the named server only", async () => {
    const { source, calls } = fakeSource([
      hostA,
      { ...hostB, toolCalls: breakdown, toolCallList: page },
    ])
    const api = createFleet(source)
    expect(await api.toolCalls("ssh:host-b", { id: "root" })).toEqual(breakdown)
    expect(await api.toolCallList("ssh:host-b", list)).toEqual(page)
    expect(calls.map((c) => c.name)).toEqual([
      "ssh:host-b:toolCalls",
      "ssh:host-b:toolCallList",
    ])
  })
})
