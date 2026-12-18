/**
 * The preview's fake usage: the synthetic cast (`fixtures/cast.ts`), or a share of it, so a second
 * machine shows a different slice of the same story. Pure data; built once per `createFakeApi`.
 */
import { CAST_SESSIONS } from "./fixtures/cast.ts"
import type { Fixture } from "./fixtures/model.ts"

/** Sessions kept in fifths: `share` 0.6 keeps three of every five, 0 keeps none. */
export function makeFixture(now: number, share = 1): Fixture {
  const kept = Math.round(share * 5)
  return { now, sessions: CAST_SESSIONS.filter((_, i) => i % 5 < kept) }
}
