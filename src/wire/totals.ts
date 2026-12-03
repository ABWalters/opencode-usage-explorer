import * as z from "zod/mini"
import { list, MODELS_MAX, ModelInfo, num } from "./shared.ts"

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

/** The most bucket rows one Totals response holds (per model per hour for 2 days, then per day). */
export const SLICES_MAX = 6000

export const TotalsRequest = z.object({
  /** The viewer's IANA time zone. */
  tz: z.optional(z.string()),
  /** The viewer's clock, ms, so every machine buckets on the same boundaries. */
  now: z.optional(num),
})

/**
 * Everything the Totals view draws, pre-bucketed: one slice per model per hour for the last two days
 * and per model per day before that, each stamped with its bucket start. Both metrics and every
 * period are in it, so switching them needs no new request.
 */
export const Totals = z.object({
  /** Server clock when read, ms. */
  now: num,
  /** Ordered by total tokens, largest first. */
  models: list(ModelInfo, MODELS_MAX),
  rows: list(Slice, SLICES_MAX),
  /**
   * False while the server is still indexing older history: the rows hold the newest usage first
   * and more arrives on the next request. True once every day in the lookback is in.
   */
  complete: z.boolean(),
})
