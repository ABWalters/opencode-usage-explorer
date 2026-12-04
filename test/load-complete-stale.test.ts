import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createCompleteLoad } from "../src/gui/state/load-complete.ts"

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Fetches that resolve when the test says so, one per call, in call order. */
function deferred() {
  const pending: Array<(v: { complete: boolean }) => void> = []
  const fetch = () =>
    new Promise<{ complete: boolean }>((resolve) => {
      pending.push(resolve)
    })
  return { fetch, pending }
}

describe("createCompleteLoad settles only the newest request", () => {
  test("a stale partial answer does not schedule a re-poll", async () => {
    await createRoot(async (dispose) => {
      const { fetch, pending } = deferred()
      const load = createCompleteLoad(() => "k", fetch)
      load.retry() // the stale request (previous period)
      load.retry() // the newest request (the user's change)
      expect(pending.length).toBe(2)
      pending[0]?.({ complete: false }) // stale, partial: must not schedule anything
      await wait(10)
      await wait(2600) // the re-poll pause (RETRY_MS) would have fired by now
      expect(pending.length).toBe(2)
      dispose()
    })
  }, 10_000)

  test("the newest partial answer does schedule a re-poll", async () => {
    await createRoot(async (dispose) => {
      const { fetch, pending } = deferred()
      const load = createCompleteLoad(() => "k", fetch)
      load.retry()
      load.retry()
      pending[0]?.({ complete: true })
      pending[1]?.({ complete: false })
      await wait(10)
      await wait(2600)
      expect(pending.length).toBe(3)
      expect(load.quiet()).toBe(true)
      dispose()
    })
  }, 10_000)
})
