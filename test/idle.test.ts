import { describe, expect, test } from "bun:test"
import { idleGaps, warpTime } from "../src/model/idle.ts"
import { timeline } from "../src/model/timeline.ts"
import type { Dataset } from "../src/model/dataset.ts"
import { detail, NOW, row } from "./fixtures.ts"
import { HOUR, MINUTE as MIN } from "../src/shared/time.ts"

describe("idle gaps", () => {
  test("a pause longer than 20 minutes with nothing running is a gap; a subagent running through it is not", () => {
    expect(
      idleGaps([
        [0, 5 * MIN],
        [10 * MIN, 12 * MIN],
        [8 * HOUR, 8 * HOUR + MIN],
      ]),
    ).toEqual([{ from: 12 * MIN, to: 8 * HOUR }])
    expect(
      idleGaps([
        [0, MIN],
        [5 * MIN, 9 * HOUR],
        [8 * HOUR, 8 * HOUR + MIN],
      ]),
    ).toEqual([])
  })

  test("the axis squeezes a gap to a small fixed share and keeps the busy parts in proportion", () => {
    const gaps = [{ from: 10 * MIN, to: 8 * HOUR }]
    const last = 8 * HOUR + 10 * MIN
    const at = warpTime(0, last, gaps)
    expect(at(0)).toBe(0)
    expect(at(last)).toBeCloseTo(1)
    expect(at(10 * MIN)).toBeCloseTo(0.475)
    expect(at(8 * HOUR)).toBeCloseTo(0.525)
    // Monotonic across the gap.
    expect(at(4 * HOUR)).toBeGreaterThan(at(10 * MIN))
    expect(at(4 * HOUR)).toBeLessThan(at(8 * HOUR))
  })

  test("a session without gaps keeps a linear axis", () => {
    const at = warpTime(1000, 3000, [])
    expect(at(2000)).toBe(0.5)
  })

  test("sessionDetail and timeline carry the gaps, and the activity strip uses the squeezed axis", () => {
    const ds: Dataset = {
      now: NOW,
      models: [{ key: "p/a", provider: "p", id: "a" }],
      sessions: [{ id: "root", title: "Root", tools: {}, compactions: 0 }],
      units: [
        { s: 0, id: "root", title: "Root", agent: "build", depth: 0, parent: -1, created: 0 },
      ],
      agentNames: ["build"],
      rows: [
        row({ t: 0, e: MIN, input: 1 }),
        row({ t: 2 * MIN, e: 3 * MIN, input: 1 }),
        row({ t: 10 * HOUR, e: 10 * HOUR + MIN, input: 1 }),
      ],
    }
    const d = detail(ds, 0)
    expect(d.idle).toEqual([{ from: 3 * MIN, to: 10 * HOUR }])
    const t = timeline(d, "tokens")
    expect(t.idle).toEqual(d.idle)
    expect(t.at(d.last)).toBeCloseTo(1)
    // Two messages in the first busy stretch land in the first bins, not spread over ten hours.
    expect(d.activity.slice(0, 24).reduce((n, x) => n + x, 0)).toBe(2)
  })
})
