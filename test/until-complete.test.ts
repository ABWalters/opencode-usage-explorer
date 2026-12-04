import { describe, expect, test } from "bun:test"
import { createRetry, MAX_PAUSE } from "../src/gui/state/until-complete.ts"
import { BUDGET_MS, RETRY_MS } from "../src/pacing.ts"

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe("pacing", () => {
  test("the GUI waits more than twice the server's budget before asking again", () => {
    expect(BUDGET_MS).toBeLessThanOrEqual(250)
    expect(RETRY_MS).toBeGreaterThanOrEqual(2 * BUDGET_MS)
  })
})

describe("createRetry", () => {
  test("asks again after the delay while partial, and stops when whole", async () => {
    let asked = 0
    const retry = createRetry(() => asked++, { delay: 5 })
    retry.settle(false)
    await wait(20)
    expect(asked).toBe(1)
    retry.settle(true)
    await wait(20)
    expect(asked).toBe(1)
  })

  test("keeps asking while partial, with no cap: a slow history takes hundreds of polls", async () => {
    let asked = 0
    const retry = createRetry(
      () => {
        asked++
        retry.settle(false)
      },
      { delay: 1 },
    )
    retry.settle(false)
    for (let i = 0; i < 3000 && asked < 200; i++) await wait(2)
    expect(asked).toBeGreaterThanOrEqual(200)
    retry.settle(true)
    const seen = asked
    await wait(20)
    expect(asked).toBe(seen)
  })

  test("a reset (a new request) starts the pause over", async () => {
    let asked = 0
    const retry = createRetry(() => asked++, { delay: 5 })
    retry.settle(false)
    retry.reset()
    await wait(20)
    expect(asked).toBe(0)
  })

  test("a slow answer waits twice as long as it took, up to the cap", async () => {
    let asked = 0
    const retry = createRetry(() => asked++, { delay: 5 })
    retry.settle(false, 30) // waits 60 ms, not 5
    await wait(30)
    expect(asked).toBe(0)
    await wait(60)
    expect(asked).toBe(1)
    retry.settle(false, 1e9)
    expect(MAX_PAUSE).toBe(10_000)
    retry.stop()
  })

  test("stop drops a pending retry", async () => {
    let asked = 0
    const retry = createRetry(() => asked++, { delay: 5 })
    retry.settle(false)
    retry.stop()
    await wait(20)
    expect(asked).toBe(0)
  })
})
