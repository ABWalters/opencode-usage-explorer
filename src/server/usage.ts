import { hostname as osHostname } from "node:os"
import { CONTRACT_VERSION } from "../wire/info.ts"
import { summarize, summarizeDay } from "../model/summary.ts"
import type { CallsRequest, ToolCallsRequest } from "../tool-types.ts"
import type { Dataset, Info, SessionDayRequest, SessionRequest, SessionsRequest } from "../types.ts"
import { createDbClient } from "./db/client.ts"
import { withVersions } from "./db/errors.ts"
import { defaultDatabasePath, resolvedPath } from "./db/open.ts"
import type { SessionUsage } from "./db/readers/sessions.ts"
import type { QuarterRow } from "./db/readers/totals.ts"
import type { SessionInput } from "./db/readers.ts"
import { LOOKBACK_MS } from "./db/usage-sql.ts"
import { parseRates } from "./rates.ts"
import { rankSessions } from "./sessions.ts"
import { foldTotals } from "./totals.ts"

export type UsageOptions = {
  /** Database file; defaults to OpenCode's database, resolved on every call. */
  path?: string
  /** Model list from OpenCode; a failure means no rates, so fallback prices apply. */
  listModels: () => Promise<unknown>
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
  const pathOf = () => opts.path ?? defaultDatabasePath()
  const client = createDbClient({ path: pathOf })
  const read = <T>(name: string, input?: unknown): Promise<T> =>
    client.call<T>(name, input).catch((e) => {
      throw withVersions(e, opts.openCodeVersion)
    })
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
      return { host, dbKey: `${host}:${resolvedPath(pathOf())}`, contractVersion: CONTRACT_VERSION }
    },
    totals: async (input: { tz?: string; now?: number }) => {
      // The viewer's clock only buckets the answer and ends the range.
      const at = input.now ?? now()
      const rows = await read<QuarterRow[]>("totals", { from: at - LOOKBACK_MS, to: at })
      return foldTotals(rows, input.tz, at)
    },
    sessions: async (input: SessionsRequest) =>
      rankSessions(await read<SessionUsage>("sessions", { from: input.from, to: input.to }), input),
    session: async (input: SessionRequest) => summarize(await dataset(input)),
    sessionDay: async (input: SessionDayRequest) => {
      const { from, to } = input
      return summarizeDay(await dataset(input, { from, to }), from, to)
    },
    toolCalls: (input: ToolCallsRequest) => read("toolCalls", input),
    toolCallList: (input: CallsRequest) => read("toolCallList", input),
  }
}
