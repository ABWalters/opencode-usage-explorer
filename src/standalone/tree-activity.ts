import { QUESTION, SUBAGENT } from "../model/tools/types.ts"
import { lengthOf, toolSpans, workSpans } from "../model/tree-wall.ts"
import type { Span } from "../model/tree-wall.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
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
  /** The first counted request's start, ms; 0 when the tree has none in the period. */
  startedAt: number
  /** The last counted request's end, ms; 0 when the tree has none in the period. */
  endedAt: number
  /** Time any work covers, counting overlaps once. */
  busyMs: number
  /**
   * Run time of the finished tool calls, subagent and question calls left out. Calls that ran in
   * parallel each add their own run time, so this can exceed busy time.
   */
  toolRunMs: number
  work: Array<Span>
  tools: Array<Span>
}

/** The activity of one tree from its rows and calls. Its calls are the tree's own tool calls. */
export function activityOf(
  work: Array<MemberWork>,
  events: Array<MemberEvent>,
  calls: Array<SessionToolCall>,
): Activity {
  const tools = calls.map((call) => ({
    tool: call.tool,
    at: call.at,
    ms: call.unfinished ? null : call.ms,
  }))
  const spans = workSpans(
    work.map((row) => ({ at: row.started, ended: row.ended })),
    events.map((event) => ({ kind: event.kind, at: event.created, ended: event.ended })),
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
    startedAt: work.length === 0 ? 0 : Math.min(...work.map((row) => row.started)),
    endedAt: work.length === 0 ? 0 : Math.max(...work.map((row) => row.ended)),
    busyMs: lengthOf(spans),
    toolRunMs,
    work: spans,
    tools: toolSpans(tools),
  }
}
