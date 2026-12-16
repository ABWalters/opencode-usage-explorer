import { existsSync } from "node:fs"
import { hostname as osHostname } from "node:os"
import { CONTRACT_VERSION } from "../wire/info.ts"
import { summarize, summarizeDay } from "../model/summary.ts"
import type { CallsPage, CallsRequest, ToolBreakdown, ToolCallsRequest } from "../wire/tools.ts"
import type { Dataset } from "../model/dataset.ts"
import type { Info } from "../wire/info.ts"
import type { SessionDayRequest, SessionRequest } from "../wire/session.ts"
import type { SessionsRequest } from "../wire/sessions.ts"
import { createDbClient } from "./db/client.ts"
import type { CacheConfig } from "./db/day-cache.ts"
import { missingDatabase, withVersions } from "./db/errors.ts"
import { resolvedPath } from "./db/open.ts"
import type { SessionUsage } from "./db/readers/sessions.ts"
import type { QuarterRow } from "./db/readers/totals.ts"
import type { SessionInput } from "./db/readers.ts"
import { LOOKBACK_MS } from "./db/usage-sql.ts"
import { parseRates } from "./rates.ts"
import { rankSessions } from "./sessions.ts"
import { foldTotals } from "./totals.ts"

type UsageOptions = {
  /** The database file to read. */
  path: string
  /** Model list from OpenCode; a failure means no rates, so fallback prices apply. */
  listModels: () => Promise<unknown>
  /** The closed-day cache: its folder, whether it is on, and a test hook (`warmMs`). */
  cache: CacheConfig
  /** Set when the options were invalid: every data read fails with it; `info` still answers. */
  configError?: Error
  /** The running OpenCode version, named in the unsupported-schema message. */
  openCodeVersion?: string
  now?: () => number
  hostname?: () => string
}

/**
 * Every data read runs in the database Worker (`db/`), which opens the file read-only and checks
 * its schema; this side sends a plain input and applies the pure model code to the plain answer.
 */
export function createUsage(opts: UsageOptions) {
  const now = opts.now ?? Date.now
  const hostname = opts.hostname ?? osHostname
  const { path, cache } = opts
  const client = createDbClient({ path: () => path })
  const read = <T>(name: string, input?: unknown): Promise<T> => {
    if (opts.configError) return Promise.reject(opts.configError)
    // Checked here, not in the Worker, so a missing file never reaches SQLite's own error.
    if (!existsSync(path)) return Promise.reject(missingDatabase(path))
    return client.call<T>(name, input).catch((e) => {
      throw withVersions(e, opts.openCodeVersion)
    })
  }
  const rates = async () => [...parseRates(await opts.listModels().catch(() => []))]
  const dataset = async (req: SessionRequest, window?: SessionInput["window"]) =>
    read<Dataset>("session", {
      req,
      rates: await rates(),
      now: now(),
      window,
    } satisfies SessionInput)
  return {
    close: () => client.close(),
    info: async (): Promise<Info> => {
      const host = hostname()
      return { host, dbKey: `${host}:${resolvedPath(path)}`, contractVersion: CONTRACT_VERSION }
    },
    totals: async (input: { tz?: string; now?: number }) => {
      // The viewer's clock only buckets the answer and ends the range.
      const at = input.now ?? now()
      // What is old enough to cache is decided by this server's clock: a client running days
      // ahead must not freeze messages still in flight.
      const range = { from: at - LOOKBACK_MS, to: at, serverNow: Math.min(at, now()), cache }
      const rows = await read<QuarterRow[]>("totals", range)
      return foldTotals(rows, input.tz, at)
    },
    sessions: async (input: SessionsRequest) => {
      const { from, to } = input
      return rankSessions(
        await read<SessionUsage>("sessions", { from, to, serverNow: now(), cache }),
        input,
      )
    },
    session: async (input: SessionRequest) => summarize(await dataset(input)),
    sessionDay: async (input: SessionDayRequest) => {
      const { from, to } = input
      return summarizeDay(await dataset(input, { from, to }), from, to)
    },
    toolCalls: (input: ToolCallsRequest) => read<ToolBreakdown>("toolCalls", input),
    toolCallList: (input: CallsRequest) => read<CallsPage>("toolCallList", input),
  }
}
