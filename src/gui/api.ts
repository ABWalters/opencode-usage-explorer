import type { Machine } from "../fleet/types.ts"
import type { CallsPage, CallsRequest, ToolBreakdown, ToolCallsRequest } from "../wire/tools.ts"
import type { Capacity } from "../wire/capacity.ts"
import type {
  SessionDay,
  SessionDayRequest,
  SessionRequest,
  SessionSummary,
} from "../wire/session.ts"
import type { SessionsData, SessionsRequest } from "../wire/sessions.ts"
import type { Totals } from "../wire/totals.ts"

/**
 * The single data seam the GUI reads through. The panel shows one machine at a time, so every
 * data request names the server (`Machine.server`) it goes to; each returns only what is on screen.
 */
export type UsageApi = {
  /** The server shown until the user picks another: the local one. Undefined when none is listed. */
  defaultServer: () => string | undefined
  /** Every machine the host lists, local first, duplicates (same database) dropped, offline ones kept. */
  machines: () => Promise<Machine[]>
  /** Pre-bucketed usage for the Totals view of one machine, in the given IANA time zone. */
  totals: (server: string, tz: string) => Promise<Totals>
  /**
   * Claude and Codex plan limits. They belong to the accounts, not a machine: the local server
   * answers, and others fill in what it cannot (not signed in there).
   */
  capacity: (force?: boolean) => Promise<Capacity>
  /** The largest sessions in a range on one machine. */
  sessions: (server: string, req: SessionsRequest) => Promise<SessionsData>
  /** One root session's summary (drivers, agents, days), from the machine that owns it. */
  session: (server: string, req: SessionRequest) => Promise<SessionSummary>
  /** The same summary restricted to one day of the session. */
  sessionDay: (server: string, req: SessionDayRequest) => Promise<SessionDay>
  /** The tool calls of one root session and its subagents, as totals per tool and group. */
  toolCalls: (server: string, req: ToolCallsRequest) => Promise<ToolBreakdown>
  /** One page of the session's ranked calls. */
  toolCallList: (server: string, req: CallsRequest) => Promise<CallsPage>
}
