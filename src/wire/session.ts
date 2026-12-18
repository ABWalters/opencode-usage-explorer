import * as z from "zod/mini"
import { AGENT_NAMES_MAX, list, MODELS_MAX, ModelInfo, modelKeys, num, str } from "./shared.ts"
import { Totals } from "./totals.ts"

export const Driver = z.object({
  key: z.enum(["output", "cacheWrite", "cacheRead", "input"]),
  label: str,
  tokens: num,
  cost: num,
})

/** One session of a tree: the root (depth 0) or a subagent, with what it used itself. */
export const AgentRow = z.object({
  /** Index into the tree's units, root first; `parent` points into the same list. */
  unit: num,
  depth: num,
  agent: str,
  title: str,
  /** The model that cost (or used) the most in this session; -1 when it sent nothing. */
  model: num,
  tokens: num,
  cost: num,
  messages: num,
  /** First message and end of the last one, ms; null when it sent nothing. */
  first: z.nullable(num),
  last: z.nullable(num),
  /** The unit that dispatched it (-1 for the root) and when its session was created, ms. */
  parent: num,
  created: num,
})

/** What one agent used across the session tree, by the agent recorded on each message. */
export const AgentSplit = z.object({
  agent: str,
  tokens: num,
  cost: num,
})

/** A stretch where nothing in the session ran, ms. */
export const IdleGap = z.object({ from: num, to: num })

/** The most subagents (and idle gaps) one detail lists; the rest only count in the totals. */
export const AGENTS_MAX = 600
export const IDLE_MAX = 500
/** Distinct tool names one detail lists. */
export const SESSION_TOOLS_MAX = 300
/** Columns in the root session's activity strip. */
export const ACTIVITY_BINS = 48

export const SessionDetail = z.object({
  first: num,
  last: num,
  minutes: num,
  tokens: num,
  cost: num,
  /** The model that cost (or used) the most. */
  model: num,
  messages: num,
  drivers: list(Driver, 4),
  hitRate: num,
  peakContext: num,
  /** The root session's own messages per slice of the timeline axis (idle gaps squeezed). */
  activity: list(num, ACTIVITY_BINS),
  idle: list(IdleGap, IDLE_MAX),
  tools: list(z.tuple([str, num]), SESSION_TOOLS_MAX),
  compactions: num,
  /** Every session in the tree, root first. Their own usage adds up to `tokens` and `cost`. */
  agents: list(AgentRow, AGENTS_MAX),
  /** The tree's usage by the agent on each message, largest first; adds up to `tokens` and `cost`. */
  split: list(AgentSplit, AGENT_NAMES_MAX),
  /** How many sessions of the tree are not in `agents` (the smallest ones, when the tree is huge). */
  omittedAgents: num,
})

/** One local calendar day of a session, midnight to midnight; a message belongs to the day it started on. */
export const Day = z.object({
  start: num,
  end: num,
  active: z.boolean(),
  cost: num,
  tokens: num,
  messages: num,
  /** First message and the end of the last one, clipped to the day; the day's start when empty. */
  first: num,
  last: num,
})
export const DAYS_MAX = 800

export const SessionRequest = z.object({
  /** The root session's id. */
  id: str,
  models: modelKeys,
  /** The viewer's IANA time zone, for the days; this machine's zone when absent. */
  tz: z.optional(str),
})

/** One root session as the detail view needs it: the summary, never the per-message rows. */
export const SessionSummary = z.object({
  id: str,
  title: str,
  /** In the order the caller asked for (so colours match the rest of the view), unseen models after. */
  models: list(ModelInfo, MODELS_MAX),
  /** Null when the session has no messages. */
  detail: z.nullable(SessionDetail),
  /** Every calendar day from the first message to the last, empty ones included. */
  days: list(Day, DAYS_MAX),
  /**
   * The session tree's usage over its whole life, bucketed by local day in the request's zone: one
   * slice per model, agent and day, in the Totals shape. Its models and agents are listed here, so
   * indexes are local to this response. Its tokens and cost add up to the detail's, unless the
   * bounds below cut old days.
   */
  slices: Totals,
})

/** The same session restricted to the messages that started in [from, to): one day of it. */
export const SessionDayRequest = z.object({
  id: str,
  /** The summary's model keys, in its order, so model indexes and colours match. */
  models: modelKeys,
  from: num,
  to: num,
})
export const SessionDay = z.object({
  models: list(ModelInfo, MODELS_MAX),
  detail: z.nullable(SessionDetail),
})

// Payload types, derived from the schemas above.
export type Driver = z.infer<typeof Driver>
export type AgentRow = z.infer<typeof AgentRow>
export type AgentSplit = z.infer<typeof AgentSplit>
export type IdleGap = z.infer<typeof IdleGap>
export type SessionDetail = z.infer<typeof SessionDetail>
export type Day = z.infer<typeof Day>
export type SessionRequest = z.infer<typeof SessionRequest>
export type SessionSummary = z.infer<typeof SessionSummary>
export type SessionDayRequest = z.infer<typeof SessionDayRequest>
export type SessionDay = z.infer<typeof SessionDay>
