import * as z from "zod/mini"
import { AGENT_NAMES_MAX, list, MODELS_MAX, ModelInfo, num, str, withinWindow } from "./shared.ts"

/** What the aggregation reads from a message. A `Row` is one; so is a bucket of them. */
export const Slice = z.object({
  /** Index into `Totals.models`. */
  m: num,
  /** Index into `Totals.agents`, or into a session's agent list. */
  a: num,
  /** Bucket start, ms. */
  t: num,
  input: num,
  output: num,
  reasoning: num,
  cacheRead: num,
  cacheWrite: num,
  /** Recorded cost in USD. */
  cost: num,
})

/** An agent that sent messages in the range, and how many sessions it sent them in. */
export const AgentInfo = z.object({
  /** The agent recorded on its messages; "unknown" when a message has none. */
  name: str,
  /** Distinct sessions (root or subagent) in which it sent a message in range. */
  sessions: num,
  other: z.optional(z.literal(true)),
})

/** The most bucket rows one Totals response holds (per model per agent per hour or day). */
export const SLICES_MAX = 6000

export const TotalsRequest = z
  .object({
    /** The viewer's IANA time zone. */
    tz: z.optional(z.string()),
    /** The messages to count: those with a time in [from, to], ms. At most `MAX_WINDOW_DAYS` long. */
    from: num,
    to: num,
    /** One slice per model and agent per hour or per day, on the viewer's local boundaries. */
    bar: z.enum(["hour", "day"]),
  })
  .check(withinWindow)

/**
 * Everything the Totals view draws for one range, pre-bucketed: one slice per model and agent per
 * bar, each stamped with its bucket start. Both metrics are in it, so switching them, or the
 * grouping by agent or model, needs no new request.
 */
export const Totals = z.object({
  /** Ordered by total tokens, largest first. */
  models: list(ModelInfo, MODELS_MAX),
  /** Ordered by total tokens, largest first. */
  agents: list(AgentInfo, AGENT_NAMES_MAX),
  rows: list(Slice, SLICES_MAX),
})

// Payload types, derived from the schemas above.
export type AgentInfo = z.infer<typeof AgentInfo>
export type Slice = z.infer<typeof Slice>
export type TotalsRequest = z.infer<typeof TotalsRequest>
export type Totals = z.infer<typeof Totals>
