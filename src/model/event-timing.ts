import { lengthOf, minusSpans } from "./tree-wall.ts"
import type { Span } from "./tree-wall.ts"

/**
 * The timing of one request row. OpenCode writes a request's own tool calls inside its window
 * (their run starts before the request completes), so the duration includes them. The model time
 * is the part of the window no tool call of that message covers.
 */

type RequestTiming = {
  /** Created to completed, in ms; null when no completion (or no time) was recorded. */
  durationMs: number | null
  /** Created to the first token, in ms; null when OpenCode recorded no first token. */
  firstTokenMs: number | null
  /** The duration covered by the request's tool calls, counted once when they overlap. */
  toolMs: number | null
  /** The duration not covered by a tool call. Null when the duration is unknown. */
  modelMs: number | null
}

/** The request fields the timing reads: its window and the first token, all in ms. */
type TimedRequest = { started: number; ended: number; firstToken: number | null }

/** The spans of the finished tool calls, grouped by the assistant message that made them. */
export function callSpansByMessage(
  calls: Array<{ message: string; at: number; ms: number | null }>,
): Map<string, Array<Span>> {
  const spans = new Map<string, Array<Span>>()
  for (const call of calls) {
    if (call.ms === null) {
      continue
    }
    const held = spans.get(call.message) ?? []
    held.push({ start: call.at, end: call.at + call.ms })
    spans.set(call.message, held)
  }
  return spans
}

/** Timing of one request, given the spans of its own tool calls. */
export function requestTiming(request: TimedRequest, calls: Array<Span>): RequestTiming {
  const durationMs = request.ended > request.started ? request.ended - request.started : null
  const firstTokenMs =
    request.firstToken === null || request.firstToken < request.started
      ? null
      : request.firstToken - request.started
  if (durationMs === null) {
    return { durationMs, firstTokenMs, toolMs: null, modelMs: null }
  }
  const modelMs = lengthOf(minusSpans([{ start: request.started, end: request.ended }], calls))
  return { durationMs, firstTokenMs, toolMs: durationMs - modelMs, modelMs }
}
