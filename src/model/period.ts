import { shortDate, stamp } from "./dates.ts"
import { rangeFor } from "./range.ts"

/** Whether a range counts back from now (relative) or starts at the calendar boundary. */
export type Basis = "relative" | "calendar"
/** The length of the range: a month, a week or a day. */
export type Span = "month" | "week" | "day"

/** What the period pill picks: how to count, how long, and how many periods back it has stepped. */
export type Period = { basis: Basis; span: Span; offset: number }

/** Rolling week: the last 7 days, ending now. */
export const DEFAULT_PERIOD: Period = { basis: "relative", span: "week", offset: 0 }

/** The pill's two menu groups, in order. */
export const PERIOD_BASES: Array<Basis> = ["relative", "calendar"]
/**
 * The spans of each group, short to long. None is longer than 30 days: a calendar month can be 31,
 * so only the rolling group has a month (the last 30 days).
 */
export const periodSpans = (basis: Basis): Array<Span> =>
  basis === "relative" ? ["day", "week", "month"] : ["day", "week"]

/** Every period steps back; a rolling one by its own length. */
export const canStepBack = (_p: Period) => true
/** There is nothing after the current period. */
export const canStepForward = (p: Period) => p.offset < 0
/** One step back (-1) or forward (+1); the current period cannot go forward. */
export function stepPeriod(p: Period, dir: -1 | 1): Period {
  if (dir > 0 && !canStepForward(p)) {
    return p
  }
  return { ...p, offset: p.offset + dir }
}

/** The same period ending now. */
export const backToNow = (p: Period): Period => ({ ...p, offset: 0 })

export const samePeriod = (a: Period, b: Period) =>
  a.basis === b.basis && a.span === b.span && a.offset === b.offset

/** The real dates a period covers: "20 – 26 Nov", "9 Nov 16:00 – 10 Nov 15:30", "Oct 2026". */
export function periodDates(p: Period, now: number): string {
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
