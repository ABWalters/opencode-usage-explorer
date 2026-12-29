import { QUESTION, SUBAGENT } from "../model/tools/types.ts"
import {
  clipInterval,
  clipSpan,
  isStaleCall,
  isStaleRequest,
  lengthOf,
  toolSpans,
  workSpans,
} from "../model/tree-wall.ts"
import type { Span } from "../model/tree-wall.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
import type { WaitKind } from "../model/wait-kind.ts"
import { memberEvents, memberWork } from "../server/db/store/session-query.ts"
import type { MemberEvent, MemberWork } from "../server/db/store/session-query.ts"

/** The open store, as the store's readers take it. */
type Store = Parameters<typeof memberWork>[0]

/** Sessions per query, which keeps each IN list well under SQLite's parameter limit. */
const BATCH = 400

/** The work rows and events of many sessions in one window, read in batches. */
export function workRowsOf(
  db: Store,
  ids: Array<string>,
  window: { from: number; to: number },
): { work: Array<MemberWork>; events: Array<MemberEvent> } {
  const work: Array<MemberWork> = []
  const events: Array<MemberEvent> = []
  for (let start = 0; start < ids.length; start += BATCH) {
    const batch = ids.slice(start, start + BATCH)
    work.push(...memberWork(db, batch, window))
    events.push(...memberEvents(db, batch, window))
  }
  return { work, events }
}

/** What one tree did: its first and last request, busy time, tool run time and its spans. */
export type Activity = {
  /** The first counted request's start inside the period, ms; 0 when there is none. */
  startedAt: number
  /** The last counted request's end inside the period, ms; 0 when there is none. */
  endedAt: number
  /** Time any work covers inside the period, counting overlaps once. */
  busyMs: number
  /**
   * Run time of the finished tool calls inside the period, subagent and question calls left out.
   * Calls that ran in parallel each add their own run time, so this can exceed busy time.
   */
  toolRunMs: number
  work: Array<Span>
  tools: Array<Span>
  /** Run time of the calls that only wait (see `wait-kind.ts`), inside the period. */
  waiting: Array<Span>
  /** Run time of the calls that may wait without a way to tell it from work, inside the period. */
  mixed: Array<Span>
}

/**
 * A tool call as the wall and tool time read it: clipped to the period, null when it covers no run
 * time. `wait` is the call's wait kind, when it has one.
 */
type WindowedTool = { tool: string; at: number; ms: number | null; wait?: WaitKind }

/**
 * The calls as the period counts them. Each run is clipped to the window, so time before or after
 * the period is left out. A call that never finished, or is stale (see `isStaleCall`), has no run.
 */
export function windowedTools(
  calls: Array<SessionToolCall>,
  window: { from: number; to: number },
): Array<WindowedTool> {
  return calls.map((call) => {
    const wait = call.wait === undefined ? {} : { wait: call.wait }
    if (call.unfinished || isStaleCall({ ms: call.ms, status: call.status, exit: call.exit })) {
      return { tool: call.tool, at: call.at, ms: null, ...wait }
    }
    const span = clipSpan({ start: call.at, end: call.at + call.ms }, window)
    return span === null
      ? { tool: call.tool, at: call.at, ms: 0, ...wait }
      : { tool: call.tool, at: span.start, ms: span.end - span.start, ...wait }
  })
}

/** The run spans of the windowed calls of one wait kind. A call that never finished has none. */
const waitSpansOf = (tools: Array<WindowedTool>, kind: WaitKind): Array<Span> =>
  tools.flatMap((t) =>
    t.wait === kind && t.ms !== null ? [{ start: t.at, end: t.at + t.ms }] : [],
  )

/**
 * The activity of one tree from its rows and calls, inside the period. Stale requests (see
 * `isStaleRequest`) count nothing: not busy time, not the first or last request. Their tokens and
 * cost stay in the totals, which the store reads separately.
 */
export function activityOf(
  work: Array<MemberWork>,
  events: Array<MemberEvent>,
  calls: Array<SessionToolCall>,
  window: { from: number; to: number },
): Activity {
  const requests = work.flatMap((row) => {
    const stale = isStaleRequest({
      ms: row.ended - row.started,
      tokens: row.tokens,
      finish: row.finish,
    })
    const span = stale ? null : clipInterval({ start: row.started, end: row.ended }, window)
    return span === null ? [] : [span]
  })
  const notices = events.flatMap((event) => {
    const span = clipInterval({ start: event.created, end: event.ended }, window)
    return span === null ? [] : [{ kind: event.kind, at: span.start, ended: span.end }]
  })
  const tools = windowedTools(calls, window)
  const spans = workSpans(
    requests.map((span) => ({ at: span.start, ended: span.end })),
    notices,
    tools,
  )
  const toolRunMs = tools.reduce(
    (total, call) =>
      call.ms !== null && call.tool !== QUESTION && call.tool !== SUBAGENT
        ? total + call.ms
        : total,
    0,
  )
  return {
    startedAt: requests.length === 0 ? 0 : Math.min(...requests.map((span) => span.start)),
    endedAt: requests.length === 0 ? 0 : Math.max(...requests.map((span) => span.end)),
    busyMs: lengthOf(spans),
    toolRunMs,
    work: spans,
    tools: toolSpans(tools),
    waiting: waitSpansOf(tools, "wait"),
    mixed: waitSpansOf(tools, "mixed"),
  }
}
