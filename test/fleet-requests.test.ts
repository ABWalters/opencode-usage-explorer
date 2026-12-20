import { describe, expect, test } from "bun:test"
import { createFleet } from "../src/fleet/fleet.ts"
import type { SessionSummary } from "../src/wire/session.ts"
import type { SessionsData } from "../src/wire/sessions.ts"
import { fakeSource, hostA, hostB, hostBTotals, unavailable } from "./fleet-kit.ts"
import type { Fake } from "./fleet-kit.ts"

const hostBSessions: SessionsData = {
  sessions: [],
  total: { tokens: 0, cost: 0 },
}
const hostBSession: SessionSummary = {
  id: "ses_1",
  title: "t",
  models: [],
  detail: null,
  days: [],
  slices: { models: [], agents: [], rows: [] },
}
const withSessions: Fake = { ...hostB, sessions: hostBSessions, session: hostBSession }

const callsTo = (calls: Array<{ name: string }>, server: string) =>
  calls.filter((c) => c.name.startsWith(`${server}:`))

const REQ = { tz: "UTC", from: 0, to: 1000, bar: "day" as const }

describe("totals", () => {
  test("asks only the chosen server, never the others", async () => {
    const { source, calls } = fakeSource([hostA, withSessions])
    const data = await createFleet(source).totals("ssh:host-b", REQ)
    expect(data).toEqual(hostBTotals)
    expect(callsTo(calls, "sidecar")).toEqual([])
    expect(calls.map((c) => c.name)).toEqual(["ssh:host-b:totals"])
  })

  test("sends the request as given", async () => {
    const { source, calls } = fakeSource([hostA])
    const req = { ...REQ, tz: "Europe/Berlin", bar: "hour" as const }
    await createFleet(source).totals("sidecar", req)
    expect(calls.map((c) => c.input)).toEqual([req])
  })

  test("a host rejection reaches the GUI as an Error with its message", async () => {
    const down: Fake = { ...withSessions, totals: { reject: unavailable } }
    const { source } = fakeSource([down])
    await expect(createFleet(source).totals("ssh:host-b", REQ)).rejects.toThrow("no usage rpc")
  })

  test("an offline or incompatible machine is not asked at all", async () => {
    const old: Fake = { ...withSessions, id: "old", compatible: false }
    const { source, calls, set } = fakeSource([hostA, old])
    const api = createFleet(source)
    await expect(api.totals("old", REQ)).rejects.toThrow("That machine has an incompatible version")
    set("sidecar", undefined)
    await expect(api.totals("sidecar", REQ)).rejects.toThrow("That machine is offline")
    expect(calls).toEqual([])
  })
})

describe("sessions and session", () => {
  const req = { from: 0, to: 1, models: [], limit: 10 }

  test("sessions goes to the named server only", async () => {
    const { source, calls } = fakeSource([hostA, withSessions])
    const data = await createFleet(source).sessions("ssh:host-b", req)
    expect(data).toEqual(hostBSessions)
    expect(calls.map((c) => c.name)).toEqual(["ssh:host-b:sessions"])
    expect(calls[0].input).toEqual(req)
  })

  test("session goes to the named server with the plain id", async () => {
    const { source, calls } = fakeSource([hostA, withSessions])
    const data = await createFleet(source).session("ssh:host-b", { id: "ses_1", models: [] })
    expect(data).toEqual(hostBSession)
    expect(calls.map((c) => c.name)).toEqual(["ssh:host-b:session"])
    expect(calls[0].input).toEqual({ id: "ses_1", models: [] })
  })

  test("both reject an offline machine and pass host rejections through as Errors", async () => {
    const down: Fake = {
      ...withSessions,
      sessions: { reject: unavailable },
      session: { reject: unavailable },
    }
    const { source } = fakeSource([down])
    const api = createFleet(source)
    await expect(api.sessions("ssh:host-b", req)).rejects.toThrow("no usage rpc")
    await expect(api.session("ssh:host-b", { id: "x", models: [] })).rejects.toThrow("no usage rpc")
    await expect(api.sessions("ghost", req)).rejects.toThrow("That machine is offline")
  })
})

describe("toolCalls and toolCallList", () => {
  const breakdown = {
    id: "root",
    calls: 0,
    ordinary: {
      tool: "tools",
      group: "all",
      n: 0,
      ms: 0,
      tok: 0,
      cost: 0,
      p50: 0,
      p95: 0,
      max: 0,
      errors: 0,
    },
    toolTotal: 0,
    tools: [],
    hint: null,
  }
  const page = { total: 0, ms: 0, tok: 0, calls: [] }
  const list = { id: "root", sort: "slowest" as const, offset: 0, limit: 10 }

  test("each asks the named server only", async () => {
    const { source, calls } = fakeSource([
      hostA,
      { ...withSessions, toolCalls: breakdown, toolCallList: page },
    ])
    const api = createFleet(source)
    expect(await api.toolCalls("ssh:host-b", { id: "root" })).toEqual(breakdown)
    expect(await api.toolCallList("ssh:host-b", list)).toEqual(page)
    expect(calls.map((c) => c.name)).toEqual(["ssh:host-b:toolCalls", "ssh:host-b:toolCallList"])
  })
})
