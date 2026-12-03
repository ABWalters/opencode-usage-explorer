/**
 * The RPC the server part registers and the GUI calls: an `as const` object whose method inputs and
 * outputs are Zod mini schemas (Standard Schema), so one schema is the type and the host's runtime
 * check (decision: docs/decisions/2026-12-03-plugin-rpc-zod-mini-contract.md). Payload types are
 * derived in `types.ts`. Every list is bounded and the heavy views load in steps: `totals` and
 * `sessions` are aggregated on the server, a session's detail and tool calls load when opened, and
 * ranked calls come one page at a time.
 */

import { Capacity, CapacityRequest } from "./wire/capacity.ts"
import { Info, InfoRequest } from "./wire/info.ts"
import { SessionDay, SessionDayRequest, SessionRequest, SessionSummary } from "./wire/session.ts"
import { SessionsData, SessionsRequest } from "./wire/sessions.ts"
import { CallsPage, CallsRequest, ToolBreakdown, ToolCallsRequest } from "./wire/tools.ts"
import { Totals, TotalsRequest } from "./wire/totals.ts"

export const TokenUsageRPC = {
  id: "token-usage.data",
  methods: {
    /** Which machine and database answers. */
    info: { input: InfoRequest, output: Info },
    /**
     * Pre-bucketed usage for the Totals view. `tz` is the viewer's IANA time zone; `now` is the
     * viewer's clock (ms), so every machine buckets on the same boundaries. Reads the server's
     * rollup, so it costs the same on a large history; `complete` is false while that indexes.
     */
    totals: { input: TotalsRequest, output: Totals },
    /**
     * Claude and Codex subscription limits, read from the provider's usage endpoint and cached for
     * 60 s. `force` skips the cache, but never re-reads within 10 s.
     */
    capacity: { input: CapacityRequest, output: Capacity },
    /** The largest sessions in a range (at most 50 per metric). */
    sessions: { input: SessionsRequest, output: SessionsData },
    /** One root session's summary: drivers, agents, idle gaps, days. No per-message rows. */
    session: { input: SessionRequest, output: SessionSummary },
    /** The same summary for the messages that started in one day of the session. */
    sessionDay: { input: SessionDayRequest, output: SessionDay },
    /** The tool calls of a session tree, as totals per tool and group. No individual calls. */
    toolCalls: { input: ToolCallsRequest, output: ToolBreakdown },
    /** One page of a session tree's calls, ranked and filtered on the server. */
    toolCallList: { input: CallsRequest, output: CallsPage },
  },
  events: {},
} as const
