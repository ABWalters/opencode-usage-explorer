import { describe, expect, test } from "bun:test"
import { createFleet } from "../src/fleet/fleet.ts"
import { fakeSource, hostA, slice, totalsOf } from "./fleet-kit.ts"
import type { Fake } from "./fleet-kit.ts"

const REQ = { tz: "UTC", from: 0, to: 1000, bar: "day" as const }
const answering: Fake = {
  ...hostA,
  capacity: { now: 1, providers: [{ id: "claude", state: "signed-out" }] },
}
/** A machine whose connection is up but never answers. */
const silent: Fake = {
  id: "ssh:host-c",
  name: "Host C",
  info: { hang: true },
  totals: { hang: true },
  sessions: { hang: true },
  capacity: { hang: true },
}
const quick = { call: 30, probe: 30 }

describe("a machine that never answers", () => {
  test("is listed offline, with the reason, while the others still show", async () => {
    const { source } = fakeSource([answering, silent])
    expect(await createFleet(source, quick).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true, fillApiPricing: false },
      {
        server: "ssh:host-c",
        name: "Host C",
        online: false,
        reason: "Host C didn't answer within 30 ms",
      },
    ])
  })

  test("fails a data request with a readable message instead of waiting forever", async () => {
    const { source } = fakeSource([answering, silent])
    const fleet = createFleet(source, quick)
    const message = "Host C didn't answer within 30 ms"
    await expect(fleet.totals("ssh:host-c", REQ)).rejects.toThrow(message)
    await expect(
      fleet.sessions("ssh:host-c", { from: 0, to: 1, models: [], limit: 5 }),
    ).rejects.toThrow(message)
  })

  test("plan limits come from the machine that answers", async () => {
    const { source } = fakeSource([silent, answering])
    const capacity = await createFleet(source, quick).capacity()
    expect(capacity.providers).toEqual([{ id: "claude", state: "signed-out" }])
  })

  test("plan limits fail with the reason when no machine answers", async () => {
    const { source } = fakeSource([silent])
    await expect(createFleet(source, quick).capacity()).rejects.toThrow(
      "Host C didn't answer within 30 ms",
    )
  })

  test("a later call works again once the machine answers", async () => {
    const { source, set } = fakeSource([answering, silent])
    const fleet = createFleet(source, quick)
    await expect(fleet.totals("ssh:host-c", REQ)).rejects.toThrow("didn't answer")
    set("ssh:host-c", { ...silent, totals: totalsOf(["x/one"], [slice(0, 20, 7)]) })
    expect((await fleet.totals("ssh:host-c", REQ)).rows).toHaveLength(1)
  })
})
