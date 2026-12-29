import { HOUR } from "../shared/time.ts"
import { QUESTION, SUBAGENT } from "./tools/types.ts"

/**
 * Wall time of a session tree, as spans of ms. A span runs from `start` up to `end`. Inputs carry
 * times, names and run times only, never message text, tool input or command text.
 */

export type Span = { start: number; end: number }

/**
 * A request or tool call that runs longer than this and did not finish cleanly is stale: OpenCode
 * left it open after an interruption, so its end says nothing about work. Long calls that finished
 * (a sleep, a watch) stay work.
 */
const STALE_MS = 2 * HOUR

/** A request is stale when it is over STALE_MS and either produced no tokens or ended in error. */
export const isStaleRequest = (request: { ms: number; tokens: number; finish: string }): boolean =>
  request.ms > STALE_MS && (request.tokens === 0 || request.finish === "error")

/**
 * A call is stale when it is over STALE_MS, did not end ok, and left no exit status. A command that
 * failed with an exit code ran to its end, so its run time is real.
 */
export const isStaleCall = (call: { ms: number; status: string; exit?: number }): boolean =>
  call.ms > STALE_MS && call.status !== "ok" && call.exit === undefined

/** The part of a span inside a window, or null when none of it is inside. */
export function clipSpan(span: Span, window: { from: number; to: number }): Span | null {
  const start = Math.max(span.start, window.from)
  const end = Math.min(span.end, window.to)
  return end > start ? { start, end } : null
}

/**
 * Like `clipSpan`, but a span with no length (an instant such as a user turn, or a zero-length
 * request) is kept when its time is inside the window. Null only when the span lies outside.
 */
export function clipInterval(span: Span, window: { from: number; to: number }): Span | null {
  if (span.end < window.from || span.start > window.to) {
    return null
  }
  const start = Math.max(span.start, window.from)
  return { start, end: Math.max(start, Math.min(span.end, window.to)) }
}

/** The request fields the wall time reads: when it started and ended. */
type WorkRequest = { at: number; ended: number }
/** The event fields the wall time reads. Only compactions cover time. */
type WorkEvent = { kind: string; at: number; ended: number }
/** The call fields the wall time reads. `ms` is null for a call that never finished. */
type WorkTool = { tool: string; at: number; ms: number | null }

/** Sorts spans and merges the ones that overlap or touch. Empty spans are dropped. */
function unionOf(spans: Array<Span>): Array<Span> {
  const sorted = spans
    .filter((span) => span.end > span.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: Array<Span> = []
  for (const span of sorted) {
    const last = merged.at(-1)
    if (last !== undefined && span.start <= last.end) {
      last.end = Math.max(last.end, span.end)
    } else {
      merged.push({ start: span.start, end: span.end })
    }
  }
  return merged
}

/** The time the spans cover, in ms, counting any overlap once. */
export const lengthOf = (spans: Array<Span>): number =>
  unionOf(spans).reduce((total, span) => total + (span.end - span.start), 0)

/** The parts of `a` that `b` does not cover, merged and in time order. */
export function minusSpans(a: Array<Span>, b: Array<Span>): Array<Span> {
  const cut = unionOf(b)
  const out: Array<Span> = []
  let first = 0
  for (const span of unionOf(a)) {
    while (first < cut.length && (cut[first]?.end ?? 0) <= span.start) {
      first++
    }
    let from = span.start
    for (let k = first; k < cut.length && (cut[k]?.start ?? 0) < span.end; k++) {
      const piece = cut[k]
      if (piece === undefined) {
        break
      }
      if (piece.start > from) {
        out.push({ start: from, end: piece.start })
      }
      from = Math.max(from, piece.end)
    }
    if (from < span.end) {
      out.push({ start: from, end: span.end })
    }
  }
  return out
}

/**
 * The spans that count as work: each request (usable or not), each compaction, and each finished
 * tool call except a question. A subagent call covers its child's run. A question is a wait for
 * the user, so its time is cut out of the request that held it: a question inside a request still
 * counts as waiting. A call that never finished has no end and covers nothing.
 */
export function workSpans(
  requests: Array<WorkRequest>,
  events: Array<WorkEvent>,
  tools: Array<WorkTool>,
): Array<Span> {
  const work: Array<Span> = [
    ...requests.map((r) => ({ start: r.at, end: r.ended })),
    ...events.flatMap((e) => (e.kind === "compaction" ? [{ start: e.at, end: e.ended }] : [])),
    ...tools.flatMap((t) =>
      t.tool !== QUESTION && t.ms !== null ? [{ start: t.at, end: t.at + t.ms }] : [],
    ),
  ]
  return minusSpans(work, questionSpans(tools))
}

/** The spans a question covers: from when it was asked until it ran out. */
export const questionSpans = (tools: Array<WorkTool>): Array<Span> =>
  tools.flatMap((t) =>
    t.tool === QUESTION && t.ms !== null ? [{ start: t.at, end: t.at + t.ms }] : [],
  )

/** The spans of tool run time: finished calls that are neither a question nor a subagent. */
export const toolSpans = (tools: Array<WorkTool>): Array<Span> =>
  tools.flatMap((t) =>
    t.tool !== QUESTION && t.tool !== SUBAGENT && t.ms !== null
      ? [{ start: t.at, end: t.at + t.ms }]
      : [],
  )

type WallSplit = {
  /** The first start among the work and the waits, ms. 0 when there is neither. */
  startedAt: number
  /** The last end among the work and the waits, ms. 0 when there is neither. */
  endedAt: number
  /** `endedAt` minus `startedAt`. */
  wallMs: number
  /** Time any work covers, counting overlaps once. */
  busyMs: number
  /** The part of busy time with a tool call running (counted once when calls overlap). */
  toolBusyMs: number
  /** Busy time with no tool call running: the model, and the gaps between calls. */
  modelMs: number
  /** Time a question or a user turn's wait covers, outside busy time. */
  waitingUserMs: number
  /**
   * Busy time spent in calls that only wait (sleep, watch, poll). It is part of busy time and of
   * tool time, so it is never added to the wall. Work lies between busy time less this and
   * `mixedWaitMs` (a lower bound) and busy time less this alone (an upper bound).
   */
  waitingMs: number
  /**
   * Busy time in calls that wait for part of their run, or may wait on a lock, outside
   * `waitingMs`. Their waiting cannot be told apart from their work, so this is an upper bound
   * on the time they waited.
   */
  mixedWaitMs: number
  /** Wall time that is neither busy nor waiting. Never negative: the window covers both. */
  idleMs: number
}

/** The part of `a` that `b` covers, merged and in time order. */
const intersectSpans = (a: Array<Span>, b: Array<Span>): Array<Span> =>
  minusSpans(a, minusSpans(a, b))

/** The first start and the last end of some spans; both 0 when there are none. */
function boundsOf(spans: Array<Span>): { startedAt: number; endedAt: number } {
  if (spans.length === 0) {
    return { startedAt: 0, endedAt: 0 }
  }
  return {
    startedAt: Math.min(...spans.map((span) => span.start)),
    endedAt: Math.max(...spans.map((span) => span.end)),
  }
}

/**
 * Splits a turn's wall time. `models` are the spans where some session generates: each session's
 * request windows minus that session's own tool calls, unioned over the sessions. A tool call of
 * one session therefore does not take time from another session that is generating, so parallel
 * children keep their model time. Busy time that no model span covers is tool time; `checks` are
 * the spans of check calls, and they take their share of it first. So model, check and other tool
 * time add up to busy time, and busy, waiting on the user and idle add up to the wall time.
 */
export function splitTurn(input: {
  work: Array<Span>
  waits: Array<Span>
  models: Array<Span>
  checks: Array<Span>
}): {
  startedAt: number
  wallMs: number
  busyMs: number
  modelMs: number
  checkMs: number
  otherToolMs: number
  waitingUserMs: number
  idleMs: number
} {
  const { startedAt, endedAt } = boundsOf([...input.work, ...input.waits])
  const busy = unionOf(input.work)
  const model = intersectSpans(busy, input.models)
  const toolOnly = minusSpans(busy, model)
  const busyMs = lengthOf(busy)
  const modelMs = lengthOf(model)
  const checkMs = lengthOf(intersectSpans(toolOnly, input.checks))
  const waitingUserMs = lengthOf(minusSpans(input.waits, busy))
  const wallMs = endedAt - startedAt
  return {
    startedAt,
    wallMs,
    busyMs,
    modelMs,
    checkMs,
    otherToolMs: busyMs - modelMs - checkMs,
    waitingUserMs,
    idleMs: wallMs - busyMs - waitingUserMs,
  }
}

/**
 * Splits the wall time of a tree over the window that holds all its work and waits. Busy time
 * splits into tool and model time, and waiting on the user and idle time are what is left of the
 * window, so the four parts add up to the wall time. `tools` are the tool spans (see toolSpans),
 * and `waits` are the spans a question or a waiting user turn covers. `waiting` and `mixed` are
 * the tool spans of calls that only wait, and of calls that may wait; both are read inside busy
 * time only, so they split busy time without adding to the wall.
 */
export function wallSplit(input: {
  work: Array<Span>
  tools: Array<Span>
  waits: Array<Span>
  waiting?: Array<Span>
  mixed?: Array<Span>
}): WallSplit {
  const { startedAt, endedAt } = boundsOf([...input.work, ...input.waits])
  const busy = unionOf(input.work)
  const busyMs = lengthOf(busy)
  const modelMs = lengthOf(minusSpans(busy, input.tools))
  const waitingUserMs = lengthOf(minusSpans(input.waits, busy))
  const waiting = intersectSpans(busy, input.waiting ?? [])
  const mixed = minusSpans(intersectSpans(busy, input.mixed ?? []), waiting)
  const wallMs = endedAt - startedAt
  return {
    startedAt,
    endedAt,
    wallMs,
    busyMs,
    toolBusyMs: busyMs - modelMs,
    modelMs,
    waitingUserMs,
    waitingMs: lengthOf(waiting),
    mixedWaitMs: lengthOf(mixed),
    idleMs: wallMs - busyMs - waitingUserMs,
  }
}
