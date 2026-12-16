import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createLoad } from "../src/gui/state/load.ts"
import { useTotals } from "../src/gui/state/use-totals.ts"
import type { Totals } from "../src/types.ts"

const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms))
const WARMING = "Reading usage history for the first time: 3 of 40 days."
const totals = { now: 1, rows: [], models: [] } as unknown as Totals

describe("a warming error is an ordinary error that the next ask clears", () => {
  test("Totals shows it, keeps the data it had, and the next refresh recovers", async () => {
    await createRoot(async (dispose) => {
      const t = useTotals()
      t.start(() => Promise.reject(new Error(WARMING)))
      await wait()
      expect(t.error()).toBe(WARMING)
      expect(t.data()).toBeUndefined()
      t.start(async () => totals) // Retry, or the 60 s refresh
      await wait()
      expect(t.error()).toBeUndefined()
      expect(t.data()).toBe(totals)
      t.start(() => Promise.reject(new Error(WARMING)))
      await wait()
      expect(t.error()).toBe(WARMING)
      expect(t.data()).toBe(totals) // the notice sits over the old data
      t.start(async () => totals)
      await wait()
      expect(t.error()).toBeUndefined()
      dispose()
    })
  })

  test("a load keeps its error until Retry, which clears it", async () => {
    await createRoot(async (dispose) => {
      let warm = true
      const load = createLoad(
        () => "k",
        async () => (warm ? Promise.reject(new Error(WARMING)) : 1),
      )
      load.retry()
      await wait()
      expect(load.error()).toBe(WARMING)
      warm = false
      load.retry()
      await wait()
      expect(load.error()).toBeUndefined()
      expect(load.data()).toBe(1)
      dispose()
    })
  })

  test("the periodic refresh asks again after a failure only", async () => {
    await createRoot(async (dispose) => {
      let warm = true
      let asked = 0
      const load = createLoad(
        () => "k",
        async () => {
          asked++
          return warm ? Promise.reject(new Error(WARMING)) : 1
        },
      )
      load.retry()
      await wait()
      load.refresh() // still warming: asks, fails again
      await wait()
      expect([asked, load.error()]).toEqual([2, WARMING])
      warm = false
      load.refresh()
      await wait()
      expect([asked, load.error(), load.data()]).toEqual([3, undefined, 1])
      load.refresh() // nothing failed: leaves the data alone
      await wait()
      expect(asked).toBe(3)
      dispose()
    })
  })
})
