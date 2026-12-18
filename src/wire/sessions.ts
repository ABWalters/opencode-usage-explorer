import * as z from "zod/mini"
import { MAX_WINDOW_DAYS } from "../shared/time.ts"
import { list, modelKeys, num, str, withinWindow } from "./shared.ts"

export const SESSIONS_MAX = 50
/**
 * The most local days one listed session can have. A window of `MAX_WINDOW_DAYS` elapsed days
 * touches at most two more local dates than that, because a clock change can start and end the
 * window on a shorter or longer day.
 */
export const SESSION_DAYS_MAX = MAX_WINDOW_DAYS + 2

export const SessionsRequest = z
  .object({
    from: num,
    to: num,
    /** Model keys in the order the view colours them. */
    models: modelKeys,
    /** Only count this model's usage. */
    model: z.optional(str),
    /** How many sessions to return per metric (at most `SESSIONS_MAX`). */
    limit: num,
    /** The viewer's IANA time zone, for the days; this machine's zone when absent. */
    tz: z.optional(str),
  })
  .check(withinWindow)

/** One local day of a session with usage in it. Days without usage are left out. */
export const DayTotal = z.object({
  /** Local midnight that starts the day, ms (the same key as the Totals day bars). */
  day: num,
  tokens: num,
  cost: num,
})

/** A root session with what it used inside the requested range. */
export const SessionListItem = z.object({
  id: str,
  title: str,
  tokens: num,
  cost: num,
  first: num,
  last: num,
  /** The model it spent most on in range, as an index into the request's `models`; -1 when not listed. */
  model: num,
  /**
   * Its usage per local day in range, earliest first: subagents included, the model filter applied,
   * the same tokens and cost as the item's own totals.
   */
  days: list(DayTotal, SESSION_DAYS_MAX),
})

/** The largest sessions by tokens and by cost (a session can be in both lists, so it appears once). */
export const SessionsData = z.object({
  sessions: list(SessionListItem, SESSIONS_MAX * 2),
  /** How many sessions had any usage in range, per metric. */
  total: z.object({ tokens: num, cost: num }),
})

// Payload types, derived from the schemas above.
export type SessionsRequest = z.infer<typeof SessionsRequest>
export type SessionListItem = z.infer<typeof SessionListItem>
export type SessionsData = z.infer<typeof SessionsData>
