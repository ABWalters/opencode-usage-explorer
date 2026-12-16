import type { Database } from "bun:sqlite"
import { LOOKBACK_MS, QUARTER } from "../src/server/db/usage-sql.ts"
import { type Rollup, withRollup } from "../src/server/rollup/index.ts"
import { readMeta } from "../src/server/db/readers/meta.ts"
import { rankSessions } from "../src/server/sessions.ts"
import { foldTotals } from "../src/server/totals.ts"
import type { SessionsRequest } from "../src/types.ts"
import { fixture, opus, small } from "./server-fixture.ts"

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
/** 10 Nov 2026, 15:30 UTC: a quarter-hour mark, so the hot window starts on a quarter. */
export const NOW = Date.UTC(2026, 10, 10, 15, 30)

export type At = {
  /** A rollup file; the default is a throwaway in-memory rollup, so each call builds from scratch. */
  path?: string
  budgetMs?: number
}

/** Totals from a rollup: brought up to date within its budget, then folded as the RPC folds it. */
export function rollupTotals(r: Rollup, tz?: string) {
  const complete = r.sync(r.now - LOOKBACK_MS)
  return { ...foldTotals(r.quarterModels(r.now - LOOKBACK_MS, r.now), tz, r.now), complete }
}

export function totalsAt(db: Database, now: number, tz?: string, at: At = {}) {
  const { path = ":memory:", budgetMs = 700 } = at
  return withRollup(db, "test", { path, now, budgetMs }, (r) => rollupTotals(r, tz))
}

export function sessionsAt(db: Database, now: number, req: SessionsRequest, at: At = {}) {
  const { path = ":memory:", budgetMs = 700 } = at
  return withRollup(db, "test", { path, now, budgetMs }, (r) => {
    const complete = r.sync(req.from)
    const rows = r.sessionModels(req.from, req.to)
    return { ...rankSessions({ rows, meta: readMeta(db) }, req), complete }
  })
}

/** Deterministic numbers, so every run builds the same corpus. */
function prng(seed: number) {
  let x = seed
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    return x / 0x7fffffff
  }
}

/**
 * About 45 days of messages over a tree of sessions and two models: random millisecond times, some
 * on quarter marks, some in the hot window, a few after `now`, plus user messages and unfinished
 * assistant messages that must not count.
 */
export function corpus(now = NOW, path = ":memory:") {
  const f = fixture(
    [
      ["r1", "", "One", "build", String(now - 50 * DAY)],
      ["c1", "r1", "Child", "worker", String(now - 49 * DAY)],
      ["g1", "c1", "Grand", "explore", String(now - 48 * DAY)],
      ["r2", "", "Two", "build", String(now - 40 * DAY)],
      ["r3", "", "Three", "build", String(now - 2 * DAY)],
      ["c3", "r3", "Child3", "worker", String(now - 2 * DAY)],
      ["r4", "", "Four", "", String(now - 1 * DAY)],
    ],
    path,
  )
  const ids = ["r1", "c1", "g1", "r2", "r3", "c3", "r4"]
  const rnd = prng(7)
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)] as T
  const models = [opus, small, { ...opus, variant: "low" }, { id: "gem", providerID: "google" }]
  for (let i = 0; i < 1400; i++) {
    const back = rnd() * 45 * DAY
    let t = Math.floor(now - back)
    if (i % 5 === 0) t = t - (t % QUARTER) // on a quarter mark
    if (i % 17 === 0) t = now - Math.floor(rnd() * 40 * HOUR) // inside the hot window
    if (i % 97 === 0) t = now + Math.floor(rnd() * 3 * HOUR) // after now: never counted
    const session = pick(ids)
    const type = i % 11 === 0 ? "user" : "assistant"
    const withTokens = i % 13 !== 0
    f.msg(session, type, t, {
      model: pick(models),
      cost: Math.round(rnd() * 500) / 100,
      ...(withTokens
        ? {
            tokens: {
              input: Math.floor(rnd() * 5000),
              output: Math.floor(rnd() * 900),
              reasoning: Math.floor(rnd() * 50),
              cache: { read: Math.floor(rnd() * 80000), write: Math.floor(rnd() * 4000) },
            },
          }
        : {}),
      content: [],
    })
  }
  // A compaction, which counts, and a message with no model, which does not.
  f.msg("r1", "compaction", now - 3 * DAY + 77_777, {
    model: opus,
    cost: 1.5,
    tokens: { input: 9, output: 9, reasoning: 0, cache: { read: 1, write: 1 } },
  })
  f.msg("r2", "assistant", now - 5 * DAY, { tokens: { input: 1, output: 1 } })
  return f.db
}
