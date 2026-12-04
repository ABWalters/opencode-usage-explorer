import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { useTotals } from "../src/gui/state/use-totals.ts"
import type { Totals } from "../src/types.ts"

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const answer = (complete: boolean) => async () =>
  ({ complete, rows: [], models: [], now: 0 }) as unknown as Totals

describe("useTotals indexing", () => {
  test("the shown range says it is indexing while the answer is partial, and not once whole", async () => {
    await createRoot(async (dispose) => {
      const totals = useTotals()
      totals.start(answer(false))
      await wait(5)
      expect(totals.indexing()).toBe(true)
      totals.start(answer(true))
      await wait(5)
      expect(totals.indexing()).toBe(false)
      totals.cancel()
      dispose()
    })
  })
})
