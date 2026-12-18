import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { rangeFor } from "../src/model/range.ts"
import { DEFAULT_PERIOD } from "../src/model/period.ts"
import type { UsageApi } from "../src/fleet/types.ts"
import type { TotalsRequest } from "../src/wire/totals.ts"
import { useUsage } from "../src/gui/state/use-usage.ts"

// A date well after any real clock the test runs on: the range must follow the injected clock.
const PINNED = new Date(2026, 11, 24, 12).getTime()

/** A host that lists one machine and never answers totals or plan limits, recording the Totals asks. */
function recordingApi(asks: Array<TotalsRequest>): UsageApi {
  return {
    defaultServer: () => "preview",
    machines: async () => [{ server: "preview", name: "preview", online: true }],
    capacity: () => new Promise(() => {}),
    totals: (_server: string, req: TotalsRequest) => {
      asks.push(req)
      return new Promise(() => {})
    },
  } as unknown as UsageApi
}

describe("the GUI clock", () => {
  test("the default period's Totals range is computed from the injected clock", async () => {
    const asks: Array<TotalsRequest> = []
    const usage = createRoot(() => useUsage({ api: recordingApi(asks), now: () => PINNED }))
    // The machine list answers first; a refresh (what Retry does) then asks for the Totals.
    await new Promise((done) => {
      setTimeout(done, 0)
    })
    usage.retry()
    const expected = rangeFor(DEFAULT_PERIOD.basis, DEFAULT_PERIOD.span, PINNED, 0)
    expect(asks[0]).toMatchObject({ from: expected.start, to: expected.end, bar: expected.bar })
  })
})
