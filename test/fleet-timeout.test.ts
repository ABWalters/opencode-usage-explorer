import { describe, expect, test } from "bun:test"
import { createFleet } from "../src/fleet/fleet.ts"
import { type Fake, fakeSource, slice, totalsOf } from "./fleet-kit.ts"

const hostA: Fake = {
  id: "sidecar",
  local: true,
  info: { host: "host-a", dbKey: "a" },
  totals: totalsOf(["x/one"], [slice(0, 10, 5)]),
  capacity: { now: 1, providers: [{ id: "claude", state: "signed-out" }] },
}
/** A machine whose connection is up but never answers. */
const silent: Fake = {
  id: "ssh:vps",
  name: "Dev VPS",
  info: { hang: true },
  totals: { hang: true },
  sessions: { hang: true },
  capacity: { hang: true },
}
const quick = { call: 30, probe: 30 }

describe("a machine that never answers", () => {
  test("is listed offline, with the reason, while the others still show", async () => {
    const { source } = fakeSource([hostA, silent])
    expect(await createFleet(source, undefined, quick).machines()).toEqual([
      { server: "sidecar", name: "host-a", online: true },
      {
        server: "ssh:vps",
        name: "Dev VPS",
        online: false,
        reason: "Dev VPS didn't answer within 30 ms",
      },
    ])
  })

  test("fails a data request with a readable message instead of waiting forever", async () => {
    const { source } = fakeSource([hostA, silent])
    const fleet = createFleet(source, undefined, quick)
    const message = "Dev VPS didn't answer within 30 ms"
    await expect(fleet.totals("ssh:vps", "UTC")).rejects.toThrow(message)
    await expect(
      fleet.sessions("ssh:vps", { from: 0, to: 1, models: [], limit: 5 }),
    ).rejects.toThrow(message)
  })

  test("plan limits come from the machine that answers", async () => {
    const { source } = fakeSource([silent, hostA])
    const capacity = await createFleet(source, undefined, quick).capacity()
    expect(capacity.providers).toEqual([{ id: "claude", state: "signed-out" }])
  })

  test("plan limits fail with the reason when no machine answers", async () => {
    const { source } = fakeSource([silent])
    await expect(createFleet(source, undefined, quick).capacity()).rejects.toThrow(
      "Dev VPS didn't answer within 30 ms",
    )
  })

  test("a later call works again once the machine answers", async () => {
    const { source, set } = fakeSource([hostA, silent])
    const fleet = createFleet(source, undefined, quick)
    await expect(fleet.totals("ssh:vps", "UTC")).rejects.toThrow("didn't answer")
    set("ssh:vps", { ...silent, totals: totalsOf(["x/one"], [slice(0, 20, 7)]) })
    expect((await fleet.totals("ssh:vps", "UTC")).rows).toHaveLength(1)
  })
})
