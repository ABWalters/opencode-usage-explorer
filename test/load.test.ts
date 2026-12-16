import { describe, expect, test } from "bun:test"
import { createGateCore, FIRST_LOAD } from "../src/gui/state/load.ts"
import type { Scheduler } from "../src/gui/state/load.ts"

/** A clock the test moves by hand. */
function fake() {
  let now = 0
  let next = 1
  const timers = new Map<number, { at: number; fn: () => void }>()
  const clock: Scheduler = {
    now: () => now,
    set: (fn, ms) => {
      timers.set(next, { at: now + ms, fn })
      return next++
    },
    clear: (id) => void timers.delete(id as number),
  }
  const advance = (ms: number) => {
    const end = now + ms
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) {
        break
      }
      timers.delete(due[0])
      now = due[1].at
      due[1].fn()
    }
    now = end
  }
  return { clock, advance }
}

function gate(timing = FIRST_LOAD) {
  const { clock, advance } = fake()
  const log: Array<boolean> = []
  const core = createGateCore(timing, (shown) => log.push(shown), clock)
  return { core, advance, log }
}

describe("loading gate", () => {
  test("a load that ends inside the delay never shows a loader", () => {
    const g = gate()
    g.core.set(true)
    g.advance(149)
    g.core.set(false)
    g.advance(1000)
    expect(g.log).toEqual([])
  })

  test("a slow load shows the loader after the delay and drops it as soon as the work ends", () => {
    const g = gate()
    g.core.set(true)
    g.advance(149)
    expect(g.log).toEqual([])
    g.advance(1)
    expect(g.log).toEqual([true])
    g.advance(2000) // shown at 150 ms, the minimum (400 ms) long gone
    g.core.set(false)
    expect(g.log).toEqual([true, false] as Array<boolean>)
  })

  test("a loader that appeared is held for the minimum even if the work ends right after", () => {
    const g = gate()
    g.core.set(true)
    g.advance(160) // shown at 150
    g.core.set(false) // work ended at 160, 10 ms after the loader appeared
    g.advance(389)
    expect(g.log).toEqual([true]) // still held: it has been up for 399 ms
    g.advance(1)
    expect(g.log).toEqual([true, false])
  })

  test("work that restarts while the loader is held keeps it up", () => {
    const g = gate()
    g.core.set(true)
    g.advance(160)
    g.core.set(false)
    g.advance(100)
    g.core.set(true) // started again during the hold
    g.advance(5000)
    expect(g.log).toEqual([true])
    g.core.set(false)
    expect(g.log).toEqual([true, false])
  })

  test("no minimum: a reload dims after the delay and clears when it ends", () => {
    const g = gate({ delay: 150, min: 0 })
    g.core.set(true)
    g.advance(200)
    g.core.set(false)
    g.advance(0)
    expect(g.log).toEqual([true, false])
  })
})
