import { describe, expect, test } from "bun:test"
import { createCapacityCore, RECHECK_MS } from "../src/gui/state/capacity-core.ts"
import type { CapacityState } from "../src/gui/state/capacity-core.ts"
import type { Capacity } from "../src/wire/capacity.ts"

const data: Capacity = { now: 0, providers: [] }

/** A core over a hand-moved clock and loads the test settles itself. */
function setup() {
  let now = 1000
  const loads: Array<{ force: boolean; ok: (c: Capacity) => void; fail: (e: Error) => void }> = []
  let state: CapacityState = { busy: false }
  const core = createCapacityCore({
    load: (force) =>
      new Promise<Capacity>((ok, fail) => {
        loads.push({ force, ok, fail })
      }),
    now: () => now,
    onChange: (s) => (state = s),
  })
  return {
    core,
    loads,
    state: () => state,
    advance: (ms: number) => {
      now += ms
    },
    settle: async (i = loads.length - 1) => {
      loads[i]?.ok(data)
      await Promise.resolve()
    },
  }
}

describe("when capacity is read", () => {
  test("nothing is requested until the view opens, and nothing while it is closed", async () => {
    const t = setup()
    t.core.tick()
    t.core.refresh()
    expect(t.loads).toHaveLength(0)
    t.core.open()
    await t.settle()
    t.core.close()
    t.advance(RECHECK_MS * 3)
    t.core.tick()
    t.core.refresh()
    expect(t.loads).toHaveLength(1)
  })

  test("the tick reads only when the last attempt is five minutes old", async () => {
    const t = setup()
    t.core.open()
    await t.settle()
    t.advance(RECHECK_MS - 1)
    t.core.tick()
    expect(t.loads).toHaveLength(1)
    t.advance(1)
    t.core.tick()
    expect(t.loads).toHaveLength(2)
    expect(t.loads[1]?.force).toBe(false)
  })

  test("a refresh always reads, with force; a second one while busy does not", async () => {
    const t = setup()
    t.core.open()
    await t.settle()
    t.core.refresh()
    t.core.refresh()
    expect(t.loads.map((l) => l.force)).toEqual([false, true])
  })

  test("a failure keeps the old numbers, marks them failed, and the tick backs off", async () => {
    const t = setup()
    t.core.open()
    await t.settle()
    t.advance(RECHECK_MS)
    t.core.tick()
    t.loads[1]?.fail(new Error("offline"))
    await Promise.resolve()
    expect(t.state()).toMatchObject({ data, failed: "offline", busy: false })
    t.advance(RECHECK_MS - 1)
    t.core.tick()
    expect(t.loads).toHaveLength(2)
  })

  test("a read that finishes after the view closed is dropped", async () => {
    const t = setup()
    t.core.open()
    t.core.close()
    await t.settle(0)
    expect(t.state()).toEqual({ busy: false })
  })
})
