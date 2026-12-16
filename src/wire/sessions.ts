import * as z from "zod/mini"
import { list, modelKeys, num, str, withinWindow } from "./shared.ts"

export const SESSIONS_MAX = 50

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
  })
  .check(withinWindow)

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
