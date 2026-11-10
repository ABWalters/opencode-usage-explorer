/**
 * Shared by the server part (reads OpenCode's data) and the GUI (draws it). Wire payloads are
 * derived from the Zod schemas in `wire/`; the message-level types (`Row`, `Dataset`) stay on the
 * server side, which aggregates them before anything is sent.
 */

import type * as z from "zod/mini"
import type * as info from "./wire/info.ts"
import type * as session from "./wire/session.ts"
import type * as sessions from "./wire/sessions.ts"
import type * as shared from "./wire/shared.ts"
import type * as totals from "./wire/totals.ts"

/** Whether a range counts back from now (relative) or starts at the calendar boundary. */
export type Basis = "relative" | "calendar"
/** The length of the range: a month, a week or a day. */
export type Span = "month" | "week" | "day"
export type Metric = "tokens" | "cost"

/** Price per million tokens: input, output, cache read, cache write. */
export type Rate = z.infer<typeof shared.Rate>
export type ModelInfo = z.infer<typeof shared.ModelInfo>

/** What the aggregation reads from a message. A `Row` is one; so is a bucket of them. */
export type Slice = z.infer<typeof totals.Slice>
export type Totals = z.infer<typeof totals.Totals>

export type SessionsRequest = z.infer<typeof sessions.SessionsRequest>
export type SessionListItem = z.infer<typeof sessions.SessionListItem>
export type SessionsData = z.infer<typeof sessions.SessionsData>

export type Driver = z.infer<typeof session.Driver>
export type AgentRow = z.infer<typeof session.AgentRow>
export type IdleGap = z.infer<typeof session.IdleGap>
export type SessionDetail = z.infer<typeof session.SessionDetail>
export type Day = z.infer<typeof session.Day>
export type SessionRequest = z.infer<typeof session.SessionRequest>
export type SessionSummary = z.infer<typeof session.SessionSummary>
export type SessionDayRequest = z.infer<typeof session.SessionDayRequest>
export type SessionDay = z.infer<typeof session.SessionDay>

export type Info = z.infer<typeof info.Info>

/**
 * One assistant or compaction message. Subagent sessions are rolled into their root session. Rows
 * are read on the server and aggregated into a `SessionDetail`; they never go over the wire.
 */
export type Row = {
  /** Index into `Dataset.sessions` (the root session). */
  s: number
  /** Index into `Dataset.units`: the session that actually sent the message (the root or a subagent). */
  u: number
  /** Index into `Dataset.models`. */
  m: number
  /** Created at, ms. */
  t: number
  /** Completed at, ms (the same as `t` when the message has no end time). */
  e: number
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  /** Recorded cost in USD. */
  cost: number
}

export type SessionInfo = {
  id: string
  title: string
  /** Tool calls by tool name, across the root and its subagents. */
  tools: Record<string, number>
  compactions: number
}

/** One session in a root session's tree: the root itself (depth 0) or a subagent at any depth. */
export type UnitInfo = {
  /** Index into `Dataset.sessions` (the root of the tree). */
  s: number
  id: string
  title: string
  /** The agent the session ran as (worker, explore…), empty when unknown. */
  agent: string
  /** 0 for the root, 1 for its subagents, 2 for theirs. */
  depth: number
  /** Index into `Dataset.units` of the session that dispatched this one; -1 for the root. */
  parent: number
  /** When the session was created, ms: for a subagent, when it was dispatched. */
  created: number
}

/** A single session tree's messages: index 0 of `sessions` is the only session. Server-side only. */
export type Dataset = {
  /** Server clock when read, ms. */
  now: number
  /** In the order the caller asked for (so colours match the rest of the view), unseen models after. */
  models: ModelInfo[]
  sessions: SessionInfo[]
  /** Every session in the tree, subagents included, whether or not it sent a message. */
  units: UnitInfo[]
  rows: Row[]
}

export type * from "./limits.ts"
export type * from "./tool-types.ts"
