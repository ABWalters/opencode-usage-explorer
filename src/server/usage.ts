import { existsSync } from "node:fs"
import { hostname as osHostname } from "node:os"
import { CONTRACT_VERSION } from "../wire/info.ts"
import { summarize, summarizeDay } from "../model/summary.ts"
import type { CallsPage, CallsRequest, ToolBreakdown, ToolCallsRequest } from "../wire/tools.ts"
import type { Dataset } from "../model/dataset.ts"
import type { Info } from "../wire/info.ts"
import type { SessionDayRequest, SessionRequest } from "../wire/session.ts"
import type { SessionsRequest } from "../wire/sessions.ts"
import type { TotalsRequest } from "../wire/totals.ts"
import { createDbClient } from "./db/client.ts"
import { DbError, missingDatabase, withVersions } from "./db/errors.ts"
import { resolvedPath } from "./db/open.ts"
import type { SessionUsage } from "./db/readers/sessions.ts"
import type { TotalsRead } from "./db/readers/totals.ts"
import type { SessionDetailRead, SessionInput } from "./db/readers.ts"
import { windowProblem } from "../shared/time.ts"
import { parseRates } from "./rates.ts"
import { rankSessions } from "./sessions.ts"
import { foldTotals } from "./totals.ts"

/** The one error for a range over the limit; the wire schema checks the same rule. */
function assertWindow(from: number, to: number) {
  const problem = windowProblem(from, to)
  if (problem) {
    throw new DbError("window-too-large", problem)
  }
}

type UsageOptions = {
  /** The database file to read. */
  path: string
  /** Model list from OpenCode; a failure means no rates, so fallback prices apply. */
  listModels: () => Promise<unknown>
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
  const { path } = opts
  const client = createDbClient({ path: () => path })
  const read = <T>(name: string, input?: unknown): Promise<T> => {
    if (opts.configError) {
      return Promise.reject(opts.configError)
    }
    // Checked here, not in the Worker, so a missing file never reaches SQLite's own error.
    if (!existsSync(path)) {
      return Promise.reject(missingDatabase(path))
    }
    return client.call<T>(name, input).catch((error: unknown) => {
      throw withVersions(error, opts.openCodeVersion)
    })
  }
  const rates = async () => [...parseRates(await opts.listModels().catch(() => []))]
  const sessionInput = async (
    req: SessionRequest,
    window?: SessionInput["window"],
  ): Promise<SessionInput> => ({ req, rates: await rates(), now: now(), window })
  const dataset = async (req: SessionRequest, window?: SessionInput["window"]) =>
    read<Dataset>("session", await sessionInput(req, window))
  return {
    close: () => client.close(),
    info: async (): Promise<Info> => {
      const host = hostname()
      return { host, dbKey: `${host}:${resolvedPath(path)}`, contractVersion: CONTRACT_VERSION }
    },
    totals: async ({ tz, from, to, bar }: TotalsRequest) => {
      assertWindow(from, to)
      return foldTotals(await read<TotalsRead>("totals", { from, to }), tz, bar)
    },
    sessions: async (input: SessionsRequest) => {
      const { from, to } = input
      assertWindow(from, to)
      return rankSessions(await read<SessionUsage>("sessions", { from, to }), input)
    },
    session: async (input: SessionRequest) => {
      // One Worker read for both, so the detail and the slices come from the same snapshot.
      const detail = await read<SessionDetailRead>("sessionDetail", await sessionInput(input))
      return {
        ...summarize(detail.dataset, input.tz),
        slices: foldTotals(detail.slices, input.tz, "day"),
      }
    },
    sessionDay: async (input: SessionDayRequest) => {
      const { from, to } = input
      return summarizeDay(await dataset(input, { from, to }), from, to)
    },
    toolCalls: (input: ToolCallsRequest) => read<ToolBreakdown>("toolCalls", input),
    toolCallList: (input: CallsRequest) => read<CallsPage>("toolCallList", input),
  }
}
