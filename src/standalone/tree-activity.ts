import { QUESTION, SUBAGENT } from "../model/tools/types.ts"
import {
  clipInterval,
  clipSpan,
  isStaleCall,
  isStaleRequest,
  lengthOf,
  minusSpans,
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
  /**
   * Run time of the calls that only wait (see `wait-kind.ts`), inside the period, less the work that
   * ran beside them (another session's request, a compaction, another tool call).
   */
  waiting: Array<Span>
  /** Like `waiting`, for the calls that may wait: an upper bound on the time they waited. */
  mixed: Array<Span>
}

/**
 * A tool call as the wall and tool time read it: clipped to the period, null when it covers no run
 * time. `wait` is the call's wait kind, when it has one.
 */
type WindowedTool = {
  tool: string
  at: number
  ms: number | null
  /** The session that made the call. */
  session: string
  wait?: WaitKind
}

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
    const base = { tool: call.tool, session: call.session, ...wait }
    if (call.unfinished || isStaleCall({ ms: call.ms, status: call.status, exit: call.exit })) {
      return { ...base, at: call.at, ms: null }
    }
    const span = clipSpan({ start: call.at, end: call.at + call.ms }, window)
    return span === null
      ? { ...base, at: call.at, ms: 0 }
      : { ...base, at: span.start, ms: span.end - span.start }
  })
}

/** A request span with the session that made it. */
type SessionSpan = { session: string; span: Span }

/**
 * The work that runs beside a wait of `session`: other sessions' requests, compactions, and every
 * finished tool call that is not a wait and not a question (a question is a wait for the user). The
 * session's own request is not in it: a request covers the calls it makes, so cutting it would
 * remove every wait.
 */
function workBeside(
  session: string,
  requests: Array<SessionSpan>,
  compactions: Array<Span>,
  tools: Array<WindowedTool>,
): Array<Span> {
  return [
    ...requests.flatMap((r) => (r.session === session ? [] : [r.span])),
    ...compactions,
    ...tools.flatMap((t) =>
      t.wait === undefined && t.tool !== QUESTION && t.ms !== null
        ? [{ start: t.at, end: t.at + t.ms }]
        : [],
    ),
  ]
}

/**
 * The run spans of the calls of one wait kind, less the work that ran beside them. A parent that
 * sleeps while its child works has no waiting for that overlap: the child's work is what the tree
 * was doing. A call that never finished has no span.
 */
function waitsOf(
  kind: WaitKind,
  tools: Array<WindowedTool>,
  requests: Array<SessionSpan>,
  compactions: Array<Span>,
): Array<Span> {
  const beside = new Map<string, Array<Span>>()
  return tools.flatMap((t) => {
    if (t.wait !== kind || t.ms === null) {
      return []
    }
    let cut = beside.get(t.session)
    if (cut === undefined) {
      cut = workBeside(t.session, requests, compactions, tools)
      beside.set(t.session, cut)
    }
    return minusSpans([{ start: t.at, end: t.at + t.ms }], cut)
  })
}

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
  const requests: Array<SessionSpan> = work.flatMap((row) => {
    const stale = isStaleRequest({
      ms: row.ended - row.started,
      tokens: row.tokens,
      finish: row.finish,
    })
    const span = stale ? null : clipInterval({ start: row.started, end: row.ended }, window)
    return span === null ? [] : [{ session: row.session_id, span }]
  })
  const notices = events.flatMap((event) => {
    const span = clipInterval({ start: event.created, end: event.ended }, window)
    return span === null ? [] : [{ kind: event.kind, at: span.start, ended: span.end }]
  })
  const tools = windowedTools(calls, window)
  const spans = workSpans(
    requests.map(({ span }) => ({ at: span.start, ended: span.end })),
    notices,
    tools,
  )
  const compactions = notices.flatMap((notice) =>
    notice.kind === "compaction" ? [{ start: notice.at, end: notice.ended }] : [],
  )
  const toolRunMs = tools.reduce(
    (total, call) =>
      call.ms !== null && call.tool !== QUESTION && call.tool !== SUBAGENT
        ? total + call.ms
        : total,
    0,
  )
  const spanOf = requests.map(({ span }) => span)
  return {
    startedAt: spanOf.length === 0 ? 0 : Math.min(...spanOf.map((span) => span.start)),
    endedAt: spanOf.length === 0 ? 0 : Math.max(...spanOf.map((span) => span.end)),
    busyMs: lengthOf(spans),
    toolRunMs,
    work: spans,
    tools: toolSpans(tools),
    waiting: waitsOf("wait", tools, requests, compactions),
    mixed: waitsOf("mixed", tools, requests, compactions),
  }
}
