/**
 * The RPC the server part registers and the GUI calls: an `as const` object whose method inputs and
 * outputs are Zod mini schemas (Standard Schema), so one schema is the type and the host's runtime
 * check; each schema's payload
 * type shares its name (`wire/*.ts`). Every list is bounded and the heavy views load in steps: `totals` and
 * `sessions` are aggregated on the server, a session's detail and tool calls load when opened, and
 * ranked calls come one page at a time.
 */

import type * as z from "zod/mini"
import { Capacity, CapacityRequest } from "./capacity.ts"
import { Info, InfoRequest } from "./info.ts"
import { SessionDay, SessionDayRequest, SessionRequest, SessionSummary } from "./session.ts"
import { SessionsData, SessionsRequest } from "./sessions.ts"
import { CallsPage, CallsRequest, ToolBreakdown, ToolCallsRequest } from "./tools.ts"
import { Totals, TotalsRequest } from "./totals.ts"
import { ApiPricingRequest, ApiPricingResult } from "./api-pricing.ts"

export const TokenUsageRPC = {
  id: "token-usage.data",
  methods: {
    /** Which machine and database answers. */
    info: { input: InfoRequest, output: Info },
    /** One bounded, independently priced API-equivalent aggregate. */
    apiPricing: { input: ApiPricingRequest, output: ApiPricingResult },
    /**
     * Pre-bucketed usage for the Totals view over one range of at most 30 days (`from`, `to`).
     * `tz` is the viewer's IANA time zone and `bar` picks hourly or daily buckets on its
     * boundaries. A longer range is rejected.
     */
    totals: { input: TotalsRequest, output: Totals },
    /**
     * Claude and Codex subscription limits, read from the provider's usage endpoint and cached for
     * 60 s. `force` skips the cache, but never re-reads within 10 s.
     */
    capacity: { input: CapacityRequest, output: Capacity },
    /**
     * The largest sessions in a range (at most 50 per metric), each with its usage per local day in
     * `tz`. A range is at most 30 days.
     */
    sessions: { input: SessionsRequest, output: SessionsData },
    /**
     * One root session's summary: drivers, agents, idle gaps, days, and its day slices over its whole
     * life (in `tz`). No per-message rows.
     */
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

type Methods = typeof TokenUsageRPC.methods

/** The client end: one function per RPC method, typed from its schemas. */
export type UsageRpc = {
  [K in keyof Methods]: (
    input: z.input<Methods[K]["input"]>,
  ) => Promise<z.output<Methods[K]["output"]>>
}

/** The server end: one handler per RPC method; each gets its decoded input and answers its output. */
export type UsageHandlers = {
  [K in keyof Methods]: (
    input: z.output<Methods[K]["input"]>,
  ) => z.input<Methods[K]["output"]> | Promise<z.input<Methods[K]["output"]>>
}
