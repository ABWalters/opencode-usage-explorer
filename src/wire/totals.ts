import * as z from "zod/mini"
import { list, MODELS_MAX, ModelInfo, num, withinWindow } from "./shared.ts"

/** What the aggregation reads from a message. A `Row` is one; so is a bucket of them. */
export const Slice = z.object({
  /** Index into `Totals.models`. */
  m: num,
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

/** The most bucket rows one Totals response holds (per model per hour, or per model per day). */
export const SLICES_MAX = 6000

export const TotalsRequest = z
  .object({
    /** The viewer's IANA time zone. */
    tz: z.optional(z.string()),
    /** The messages to count: those with a time in [from, to], ms. At most `MAX_WINDOW_DAYS` long. */
    from: num,
    to: num,
    /** One slice per model per hour or per day, on the viewer's local boundaries. */
    bar: z.enum(["hour", "day"]),
  })
  .check(withinWindow)

/**
 * Everything the Totals view draws for one range, pre-bucketed: one slice per model per bar, each
 * stamped with its bucket start. Both metrics are in it, so switching them needs no new request.
 */
export const Totals = z.object({
  /** Ordered by total tokens, largest first. */
  models: list(ModelInfo, MODELS_MAX),
  rows: list(Slice, SLICES_MAX),
})

// Payload types, derived from the schemas above.
export type Slice = z.infer<typeof Slice>
export type TotalsRequest = z.infer<typeof TotalsRequest>
export type Totals = z.infer<typeof Totals>
