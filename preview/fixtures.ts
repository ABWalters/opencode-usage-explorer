/**
 * Generated usage for the preview's fake API. Pure data: seeded PRNG, no DOM, no timers, no side effects
 * on import. Shapes are in `fixtures/model.ts`; `makeFixture` builds the whole set once per `createFakeApi`.
 */
import type { Fixture } from "./fixtures/model.ts"
import { HOUR, MINUTE, SECOND } from "../src/shared/time.ts"
import { seededRandom } from "./fixtures/prng.ts"
import { makeSession } from "./fixtures/session.ts"

/** Weight of each hour of the day: quiet overnight, busy 09:00–18:00. */
const HOURS: Array<[number, number]> = [
  [7, 1],
  [8, 2],
  [9, 3],
  [10, 3],
  [11, 2],
  [12, 2],
  [13, 3],
  [14, 3],
  [15, 3],
  [16, 3],
  [17, 2],
  [18, 2],
  [19, 1],
  [20, 1],
  [21, 1],
  [22, 0.5],
]
/** Days ago (0 = today) with a burst of extra, heavier sessions. */
const HEAVY_DAYS = new Set([5, 12, 19])
const DAYS = 35

export type FixtureOptions = {
  /** PRNG seed; each machine gets its own. Default 20261118. */
  seed?: number
  /** Multiplies the per-day session count (rounded, never negative). Default 1. */
  scale?: number
}

/** Builds about 70 root sessions over the last `DAYS` days, relative to `now`. */
export function makeFixture(now: number, options: FixtureOptions = {}): Fixture {
  const r = seededRandom(options.seed ?? 20_261_118)
  const scale = options.scale ?? 1
  const sessions: Fixture["sessions"] = []
  let seq = 0

  const today = new Date(now)
  for (let ago = DAYS - 1; ago >= 0; ago--) {
    const dayStart = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - ago,
    ).getTime()
    const weekend = [0, 6].includes(new Date(dayStart).getDay())
    const base = (weekend ? r.int(0, 1) : r.int(1, 3)) + (HEAVY_DAYS.has(ago) ? 3 : 0)
    const count = Math.max(0, Math.round(base * scale))
    for (let i = 0; i < count; i++) {
      const start =
        dayStart + r.weighted(HOURS) * HOUR + r.int(0, 59) * MINUTE + r.int(0, 59) * SECOND
      if (start > now) {
        continue
      }
      const session = makeSession(r, now, ++seq, start)
      if (session) {
        sessions.push(session)
      }
    }
  }
  return { now, sessions }
}
