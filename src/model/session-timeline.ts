import type { ToolStatus } from "../wire/tools.ts"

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
  tokens: number
  recordedUsd: number
}

export type TimelineEvent = {
  session: string
  kind: "user" | "subagent" | "compaction"
  at: number
  tokens: number
  recordedUsd: number
}

export type TimelineTool = {
  session: string
  tool: string
  at: number
  ms: number
  status: ToolStatus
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
      durationMs: number
      status: ToolStatus
    }
  /** A user turn, and how long the session sat idle before it (no request or tool running). */
  | { kind: "user"; at: number; session: string; waitMs: number }
  /** A subagent's result returned to this session. */
  | { kind: "child"; at: number; session: string }
  | {
      kind: "compaction"
      at: number
      session: string
      tokens: number
      recordedUsd: number
    }

/** At the same instant, a request comes before the calls and notices it caused. */
const ORDER: Record<TimelineEntry["kind"], number> = {
  request: 0,
  tool: 1,
  user: 2,
  child: 3,
  compaction: 4,
}

/** The latest end, ms, of a session's requests and tool calls that finished by `at`; 0 if none. */
function lastEndBefore(
  at: number,
  session: string,
  requests: Array<TimelineRequest>,
  tools: Array<TimelineTool>,
): number {
  let last = 0
  for (const r of requests) {
    if (r.session === session && r.ended <= at) {
      last = Math.max(last, r.ended)
    }
  }
  for (const t of tools) {
    if (t.session === session && t.at + t.ms <= at) {
      last = Math.max(last, t.at + t.ms)
    }
  }
  return last
}

/** The unpriced flag: tokens were used and the recorded cost is 0. */
const isUnpriced = (r: { tokens: number; recordedUsd: number }) =>
  r.recordedUsd === 0 && r.tokens > 0

/**
 * Builds the timeline in time order. A user turn's wait is the gap from the session's last finished
 * request or tool call to that turn; a turn that arrives while work still runs waits 0. The first
 * turn of a session waits 0, since nothing ran before it.
 */
export function timelineOf(
  requests: Array<TimelineRequest>,
  events: Array<TimelineEvent>,
  tools: Array<TimelineTool>,
): Array<TimelineEntry> {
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
    ...tools.map((t): TimelineEntry => ({
      kind: "tool",
      at: t.at,
      session: t.session,
      tool: t.tool,
      durationMs: t.ms,
      status: t.status,
    })),
    ...events.map((e): TimelineEntry => {
      if (e.kind === "compaction") {
        return {
          kind: "compaction",
          at: e.at,
          session: e.session,
          tokens: e.tokens,
          recordedUsd: e.recordedUsd,
        }
      }
      if (e.kind === "subagent") {
        return { kind: "child", at: e.at, session: e.session }
      }
      const last = lastEndBefore(e.at, e.session, requests, tools)
      return {
        kind: "user",
        at: e.at,
        session: e.session,
        waitMs: last === 0 ? 0 : Math.max(0, e.at - last),
      }
    }),
  ]
  return entries.sort(
    (a, b) =>
      a.at - b.at ||
      ORDER[a.kind] - ORDER[b.kind] ||
      (a.session < b.session ? -1 : a.session > b.session ? 1 : 0),
  )
}
