import { shortDate, stamp } from "./dates.ts"
import { rangeFor } from "./range.ts"

/** Whether a range counts back from now (relative) or starts at the calendar boundary. */
export type Basis = "relative" | "calendar"
/** The length of the range: a month, a week or a day. */
export type Span = "month" | "week" | "day"
export type ShortHours = 1 | 3 | 6 | 12

/** A calendar or rolling period from the original picker. */
type PresetPeriod = { basis: Basis; span: Span; offset: number }
/** An exact elapsed duration. A negative offset is a fixed interval stepped back from now. */
export type DurationPeriod = {
  basis: "duration"
  span: "hour"
  hours: ShortHours
  offset: number
  /** Exclusive end for a stepped, fixed duration; absent while it rolls with `now`. */
  fixedEnd?: number
}
/** Explicit local endpoints resolved to instants; `end` is exclusive. */
export type CustomPeriod = {
  basis: "custom"
  span: "custom"
  offset: 0
  start: number
  end: number
}
export type Period = PresetPeriod | DurationPeriod | CustomPeriod

/** Rolling week: the last 7 days, ending now. */
export const DEFAULT_PERIOD: PresetPeriod = { basis: "relative", span: "week", offset: 0 }

/** The pill's two menu groups, in order. */
export const PERIOD_BASES: Array<Basis> = ["relative", "calendar"]
/**
 * The spans of each group, short to long. None is longer than 30 days: a calendar month can be 31,
 * so only the rolling group has a month (the last 30 days).
 */
export const periodSpans = (basis: Basis): Array<Span> =>
  basis === "relative" ? ["day", "week", "month"] : ["day", "week"]

/** Every period steps back; short and custom intervals step by their elapsed length. */
export const canStepBack = (_p: Period) => true
/** There is nothing after the current period or beyond now. */
export function canStepForward(p: Period, now = Number.POSITIVE_INFINITY) {
  if (p.basis === "custom") {
    return p.end + (p.end - p.start) <= now
  }
  return p.offset < 0
}
/** One step back or forward; short rolling periods restore when they reach now. */
export function stepPeriod(p: Period, dir: -1 | 1, now = Number.POSITIVE_INFINITY): Period {
  if (dir > 0 && !canStepForward(p, now)) {
    return p
  }
  if (p.basis === "custom") {
    const length = p.end - p.start
    return { ...p, start: p.start + dir * length, end: p.end + dir * length }
  }
  if (p.basis === "duration") {
    const length = p.hours * 60 * 60_000
    const currentEnd = p.fixedEnd ?? now + p.offset * length
    const offset = p.offset + dir
    if (offset === 0) {
      return { basis: "duration", span: "hour", hours: p.hours, offset: 0 }
    }
    return { ...p, offset, fixedEnd: currentEnd + dir * length }
  }
  return { ...p, offset: p.offset + dir }
}

/** The same period ending now. */
export const backToNow = (p: Period): Period => {
  if (p.basis === "custom") {
    return p
  }
  if (p.basis === "duration") {
    return { basis: "duration", span: "hour", hours: p.hours, offset: 0 }
  }
  return { ...p, offset: 0 }
}

export const isStepped = (p: Period) => p.basis !== "custom" && p.offset < 0

export function samePeriod(a: Period, b: Period) {
  if (a.basis !== b.basis) {
    return false
  }
  if (a.basis === "custom" && b.basis === "custom") {
    return a.start === b.start && a.end === b.end
  }
  if (a.basis === "duration" && b.basis === "duration") {
    return a.hours === b.hours && a.offset === b.offset && a.fixedEnd === b.fixedEnd
  }
  return "span" in a && "span" in b && a.span === b.span && a.offset === b.offset
}

/** The real dates a period covers: "20 – 26 Nov", "9 Nov 16:00 – 10 Nov 15:30", "Oct 2026". */
export function periodDates(p: Period, now: number): string {
  if (p.basis === "custom") {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const format = (at: number) =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        fractionalSecondDigits: 3,
        hourCycle: "h23",
        timeZoneName: "shortOffset",
      }).format(at)
    return `${format(p.start)} – ${format(p.end)} (end excluded) · ${zone}`
  }
  if (p.basis === "duration") {
    const length = p.hours * 60 * 60 * 1000
    const rolling = p.offset === 0 && p.fixedEnd === undefined
    const endExclusive = p.fixedEnd ?? now + p.offset * length
    const start = rolling ? now - length : endExclusive - length
    const end = rolling ? now : endExclusive - 1
    return `${stamp(start)} – ${stamp(end)}`
  }
  const r = rangeFor(p.basis, p.span, now, p.offset)
  const a = new Date(r.start)
  const b = new Date(r.end)
  if (p.span === "day") {
    return p.basis === "relative" ? `${stamp(r.start)} – ${stamp(r.end)}` : shortDate(r.start)
  }
  if (a.getDate() === b.getDate() && a.getMonth() === b.getMonth()) {
    return shortDate(r.end)
  }
  if (a.getMonth() === b.getMonth()) {
    return `${a.getDate()} – ${shortDate(r.end)}`
  }
  return `${shortDate(r.start)} – ${shortDate(r.end)}`
}
