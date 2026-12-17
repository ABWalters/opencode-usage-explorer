/** The server's raw input to the model: one session tree's messages, before they are aggregated. */

import type { ModelInfo } from "../wire/shared.ts"
import type { Slice } from "../wire/totals.ts"

/**
 * One assistant message. Subagent sessions are rolled into their root session. Rows
 * are read on the server and aggregated into a `SessionDetail`; they never go over the wire. As a
 * `Slice`, `m` indexes `Dataset.models` and `a` indexes `Dataset.agentNames` here.
 */
export type Row = Slice & {
  /** Index into `Dataset.sessions` (the root session). */
  s: number
  /** Index into `Dataset.units`: the session that actually sent the message (the root or a subagent). */
  u: number
  /** Completed at, ms (the same as `t` when the message has no end time). */
  e: number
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

/** A single session tree's messages: index 0 of `sessions` is the only session. Never sent. */
export type Dataset = {
  /** Server clock when read, ms. */
  now: number
  /** In the order the caller asked for (so colours match the rest of the view), unseen models after. */
  models: Array<ModelInfo>
  sessions: Array<SessionInfo>
  /** Every session in the tree, subagents included, whether or not it sent a message. */
  units: Array<UnitInfo>
  /** Agent names as recorded on the messages; `Row.a` indexes this. "unknown" when none. */
  agentNames: Array<string>
  rows: Array<Row>
}
