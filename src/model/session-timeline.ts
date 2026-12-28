import type { ToolStatus } from "../wire/tools.ts"
import { QUESTION } from "./tools/types.ts"

/**
 * The session timeline: every request, tool call, user turn, child result and compaction of a
 * session tree, in time order. Inputs carry times, names, token counts and costs only. Message
 * text, tool input and output never reach this module, so the timeline cannot print them.
 */

export type TimelineRequest = {
  session: string
  /** Request start, ms. */
  at: number
  /** Request end, ms. */
  ended: number
  agent: string
  model: string
  /** 0 for a request without a token count (it was interrupted, say). */
  tokens: number
  recordedUsd: number
}

export type TimelineEvent = {
  session: string
  kind: "user" | "subagent" | "compaction"
  at: number
  ended: number
  tokens: number
  recordedUsd: number
}

export type TimelineTool = {
  session: string
  tool: string
  at: number
  /** Run time, ms; null when the call never finished. */
  ms: number | null
  status: ToolStatus | "unfinished"
}

export type TimelineEntry =
  | {
      kind: "request"
      at: number
      session: string
      agent: string
      model: string
      durationMs: number
      tokens: number
      recordedUsd: number
      /** Tokens with no recorded cost: a $0 that is not a free request. */
      unpriced: boolean
    }
  | {
      kind: "tool"
      at: number
      session: string
      tool: string
      durationMs: number | null
      status: ToolStatus | "unfinished"
    }
  /** A question put to the user: its run time is a wait for the user, not tool work. */
  | {
      kind: "question"
      at: number
      session: string
      durationMs: number | null
      status: ToolStatus | "unfinished"
    }
  /** A user turn, and how long the tree sat idle before it. Zero while any work covers it. */
  | { kind: "user"; at: number; session: string; waitMs: number }
  /** A subagent's result returned to this session. */
  | { kind: "child"; at: number; session: string }
  | {
      kind: "compaction"
      at: number
      session: string
      durationMs: number
      tokens: number
      recordedUsd: number
    }

/** At the same instant, a request comes before the calls and notices it caused. */
const ORDER: Record<TimelineEntry["kind"], number> = {
  request: 0,
  tool: 1,
  question: 2,
  user: 3,
  child: 4,
  compaction: 5,
}

/** Whether a request has a recorded cost of 0 while it used tokens. */
const isUnpriced = (r: { tokens: number; recordedUsd: number }) =>
  r.recordedUsd === 0 && r.tokens > 0

/** A span of work or a question: the interval it ran over, ms. */
type Span = { start: number; end: number }

/**
 * The work that covers a moment: requests (usable or not), tool calls other than questions (a
 * subagent call covers its child's run), and compactions. A call that never finished has no end
 * and covers nothing. A question is not work; it only marks where a wait ended.
 */
function workSpans(
  requests: Array<TimelineRequest>,
  events: Array<TimelineEvent>,
  tools: Array<TimelineTool>,
): Array<Span> {
  return [
    ...requests.map((r) => ({ start: r.at, end: r.ended })),
    ...events.flatMap((e) => (e.kind === "compaction" ? [{ start: e.at, end: e.ended }] : [])),
    ...tools.flatMap((t) =>
      t.tool !== QUESTION && t.ms !== null ? [{ start: t.at, end: t.at + t.ms }] : [],
    ),
  ]
}

/**
 * Builds the timeline in time order. A user turn waits for nothing while any work covers its
 * moment, and otherwise waits from the latest end of work or a question before it. The first turn
 * of a tree waits 0, since nothing ran before it. Turns in child sessions are not waits: a child
 * runs because its parent asked it to, so its turns are left out.
 */
export function timelineOf(
  requests: Array<TimelineRequest>,
  events: Array<TimelineEvent>,
  tools: Array<TimelineTool>,
  options: { isChild: (session: string) => boolean },
): Array<TimelineEntry> {
  const spans = workSpans(requests, events, tools)
  const anchors = [
    ...spans.map((s) => s.end),
    ...tools.flatMap((t) => (t.tool === QUESTION && t.ms !== null ? [t.at + t.ms] : [])),
  ]
  const waitBefore = (at: number): number => {
    if (spans.some((s) => s.start <= at && at <= s.end)) {
      return 0
    }
    const last = Math.max(0, ...anchors.filter((end) => end <= at))
    return last === 0 ? 0 : at - last
  }
  const entries: Array<TimelineEntry> = [
    ...requests.map((r): TimelineEntry => ({
      kind: "request",
      at: r.at,
      session: r.session,
      agent: r.agent,
      model: r.model,
      durationMs: Math.max(0, r.ended - r.at),
      tokens: r.tokens,
      recordedUsd: r.recordedUsd,
      unpriced: isUnpriced(r),
    })),
    ...tools.map((t): TimelineEntry => {
      if (t.tool === QUESTION) {
        return {
          kind: "question",
          at: t.at,
          session: t.session,
          durationMs: t.ms,
          status: t.status,
        }
      }
      return {
        kind: "tool",
        at: t.at,
        session: t.session,
        tool: t.tool,
        durationMs: t.ms,
        status: t.status,
      }
    }),
    ...events.flatMap((e): Array<TimelineEntry> => {
      if (e.kind === "compaction") {
        return [
          {
            kind: "compaction",
            at: e.at,
            session: e.session,
            durationMs: Math.max(0, e.ended - e.at),
            tokens: e.tokens,
            recordedUsd: e.recordedUsd,
          },
        ]
      }
      if (e.kind === "subagent") {
        return [{ kind: "child", at: e.at, session: e.session }]
      }
      if (options.isChild(e.session)) {
        return []
      }
      return [{ kind: "user", at: e.at, session: e.session, waitMs: waitBefore(e.at) }]
    }),
  ]
  return entries.sort(
    (a, b) =>
      a.at - b.at ||
      ORDER[a.kind] - ORDER[b.kind] ||
      (a.session < b.session ? -1 : a.session > b.session ? 1 : 0),
  )
}
