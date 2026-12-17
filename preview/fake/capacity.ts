import type { Capacity, LimitWindow, ProviderCapacity } from "../../src/wire/capacity.ts"
import { DAY, HOUR, MINUTE } from "../../src/shared/time.ts"

/** How the fake servers answer `capacity`. `stale` answers once, then fails; `loading` never does.
 * `edge` puts one window at exactly 80% (amber) and one at 79% (neutral) for the meter's tone. */
export type CapacityScenario =
  | "normal"
  | "near"
  | "edge"
  | "reached"
  | "stale"
  | "loading"
  | "signed-out"
  | "codex-off"
  | "error"

const ok = (id: "claude" | "codex", windows: Array<LimitWindow>): ProviderCapacity => ({
  id,
  state: "ok",
  windows,
})
const win = (kind: "5h" | "week", used: number, resetsIn: number, now: number): LimitWindow => ({
  kind,
  used,
  resetsAt: now + resetsIn,
})

/** [claude 5h, claude week, codex 5h, codex week] as [used %, resets in ms]. */
const READINGS: Record<"normal" | "near" | "edge" | "reached", Array<[number, number]>> = {
  normal: [
    [34, 3 * HOUR + 12 * MINUTE],
    [41, 3 * DAY + 4 * HOUR],
    [18, 4 * HOUR + 5 * MINUTE],
    [12, 5 * DAY + 20 * HOUR],
  ],
  near: [
    [91, 47 * MINUTE],
    [82, DAY + 9 * HOUR],
    [64, 2 * HOUR + 30 * MINUTE],
    [88, 2 * DAY + 3 * HOUR],
  ],
  edge: [
    [80, 2 * HOUR + 10 * MINUTE],
    [79, 4 * DAY + 2 * HOUR],
    [64, 2 * HOUR + 30 * MINUTE],
    [93, 2 * DAY + 3 * HOUR],
  ],
  reached: [
    [100, HOUR + 12 * MINUTE],
    [77, 2 * DAY + 6 * HOUR],
    [52, 3 * HOUR + 40 * MINUTE],
    [100, 2 * DAY + 6 * HOUR],
  ],
}

function readable(kind: keyof typeof READINGS, now: number): Capacity {
  const [c5, cw, x5, xw] = READINGS[kind].map(([used, resetsIn]) => [used, resetsIn] as const)
  return {
    now,
    providers: [
      ok("claude", [win("5h", ...c5, now), win("week", ...cw, now)]),
      ok("codex", [win("5h", ...x5, now), win("week", ...xw, now)]),
    ],
  }
}

/** The `capacity` answer for the nth call (from 1) a fake server gets. */
export function capacityOf(
  scenario: Exclude<CapacityScenario, "loading">,
  now: number,
  call: number,
): Capacity {
  switch (scenario) {
    case "signed-out":
      return {
        now,
        providers: [
          { id: "claude", state: "signed-out" },
          { id: "codex", state: "error", reason: "failed" },
        ],
      }
    case "codex-off":
      return {
        now,
        providers: [
          ok("claude", [
            win("5h", ...READINGS.near[0], now),
            win("week", ...READINGS.near[1], now),
          ]),
          { id: "codex", state: "error", reason: "unsupported" },
        ],
      }
    case "error":
      throw { type: "rpc.unavailable", message: "usage endpoint unreachable" }
    case "stale":
      if (call > 1) {
        throw { type: "rpc.unavailable", message: "usage endpoint unreachable" }
      }
      return readable("normal", now)
    default:
      return readable(scenario, now)
  }
}
