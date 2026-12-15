import type { Database } from "bun:sqlite"
import { hostname as osHostname } from "node:os"
import { CONTRACT_VERSION } from "../wire/info.ts"
import type { CallsRequest, ToolCallsRequest } from "../tool-types.ts"
import type { Info, SessionDayRequest, SessionRequest, SessionsRequest } from "../types.ts"
import { defaultDatabasePath, openReadonly } from "./db/open.ts"
import { assertSupported } from "./db/probe.ts"
import { parseRates } from "./rates.ts"
import { defaultRollupPath, type Rollup, withRollup } from "./rollup/index.ts"
import { startIndexer } from "./rollup/indexer.ts"
import { resolvedPath } from "./rollup/path.ts"
import { log, newPhases, requestLine } from "./rollup/profile.ts"
import { readSession, readSessionDay } from "./session.ts"
import { readSessions } from "./sessions.ts"
import { createToolCalls } from "./tool-calls.ts"
import { readTotals } from "./totals.ts"

export type UsageOptions = {
  /** Database file; defaults to OpenCode's database, resolved on every call. */
  path?: string
  /** The usage rollup's file; defaults to a cache file per database (see `defaultRollupPath`). */
  rollupPath?: string
  /** Time one request may spend back-filling the rollup (default none; see the indexer). */
  rollupBudgetMs?: number
  /** Test hook: called after each rollup chunk is read from the database. */
  onRollupChunk?: () => void
  /** Model list from OpenCode; a failure means no rates, so fallback prices apply. */
  listModels: () => Promise<unknown>
  now?: () => number
  hostname?: () => string
}

/**
 * Each call opens the database read-only, runs its queries and closes it. Totals and sessions read
 * through the usage rollup (a cache file of its own), which is brought up to date on each call.
 */
export function createUsage(opts: UsageOptions) {
  const now = opts.now ?? Date.now
  const hostname = opts.hostname ?? osHostname
  const pathOf = () => opts.path ?? defaultDatabasePath()
  const withDb = <T>(use: (db: Database) => T): T => {
    const db = openReadonly(pathOf())
    try {
      assertSupported(db) // an unsupported schema fails every read with one clear message
      return use(db)
    } finally {
      db.close()
    }
  }
  const withUsage = <T>(name: string, at: number, use: (db: Database, rollup: Rollup) => T): T => {
    const t0 = performance.now()
    const phases = newPhases()
    try {
      return withDb((db) => {
        const path = opts.rollupPath ?? defaultRollupPath(pathOf())
        return withRollup(
          db,
          pathOf(),
          {
            path,
            now: at,
            // A request never back-fills: the background indexer does, one slice at a time.
            budgetMs: opts.rollupBudgetMs ?? 0,
            atLeastOne: false,
            verify: "recent",
            onChunk: opts.onRollupChunk,
            phases,
          },
          (rollup) => {
            const answer = use(db, rollup)
            if (rollup.behind()) startIndexer({ sourcePath: pathOf(), rollupPath: path, now })
            return answer
          },
        )
      })
    } finally {
      log.debug(requestLine(name, performance.now() - t0, phases))
    }
  }
  const tools = createToolCalls()
  return {
    info: async (): Promise<Info> => {
      const host = hostname()
      return { host, dbKey: `${host}:${resolvedPath(pathOf())}`, contractVersion: CONTRACT_VERSION }
    },
    totals: async (input: { tz?: string; now?: number }) => {
      // The viewer's clock only buckets the answer. What is old enough to be stored is decided by this
      // server's clock: a client running days ahead must not freeze messages still in flight.
      const at = input.now ?? now()
      return withUsage("totals", Math.min(at, now()), (_db, rollup) =>
        readTotals(rollup, input.tz, at),
      )
    },
    sessions: async (input: SessionsRequest) =>
      withUsage("sessions", now(), (db, rollup) => readSessions(db, rollup, input)),
    session: async (input: SessionRequest) => {
      const rates = parseRates(await opts.listModels().catch(() => []))
      return withDb((db) => readSession(db, input, rates, now()))
    },
    sessionDay: async (input: SessionDayRequest) => {
      const rates = parseRates(await opts.listModels().catch(() => []))
      return withDb((db) => readSessionDay(db, input, rates, now()))
    },
    toolCalls: async (input: ToolCallsRequest) => withDb((db) => tools.breakdown(db, input)),
    toolCallList: async (input: CallsRequest) => withDb((db) => tools.list(db, input)),
  }
}
