import { describe, expect, test } from "bun:test"
import { createLatestRequest } from "../src/gui/state/latest-request.ts"
import type { CallsPage } from "../src/wire/tools.ts"

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const page = (ms: number): CallsPage => ({ calls: [], total: 0, ms, tok: ms * 2 })

describe("latest request", () => {
  test("a slower earlier query cannot replace the selected tool's result", async () => {
    // covers: usage.calls-scoped-views
    const latest = createLatestRequest()
    const old = deferred<string>()
    const current = deferred<string>()
    const values: Array<string> = []
    const errors: Array<string> = []
    latest.track(
      old.promise,
      (value) => values.push(value),
      (error) => errors.push(error),
    )
    latest.track(
      current.promise,
      (value) => values.push(value),
      (error) => errors.push(error),
    )

    current.resolve("selected tool")
    old.resolve("previous tool")
    await Promise.all([old.promise, current.promise])
    await Promise.resolve()

    expect(values).toEqual(["selected tool"])
    expect(errors).toEqual([])
  })

  test("a disposed ranked tab cannot publish totals after a scoped remount", async () => {
    const old = deferred<CallsPage>()
    const totals: Array<number | undefined> = []
    const oldRanked = createLatestRequest()
    oldRanked.track(
      old.promise,
      (value) => totals.push(value.ms),
      () => {},
    )
    oldRanked.cancel() // unmount cleanup

    const newRanked = createLatestRequest() // changed scope: tool=read
    const current = deferred<CallsPage>()
    newRanked.track(
      current.promise,
      (value) => totals.push(value.ms),
      () => {},
    )
    current.resolve(page(240))
    old.resolve(page(900))
    await old.promise
    await current.promise
    await Promise.resolve()

    expect(totals).toEqual([240])
  })
})
