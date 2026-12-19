import type { Basis, Span } from "./period.ts"
import { HOUR, MAX_WINDOW_MS } from "../shared/time.ts"
import type { Bucket } from "./buckets.ts"
import {
  MONTHS,
  pad,
  shortDate,
  startOfDay,
  startOfHour,
  WEEKDAYS,
  weekday,
  weekStart,
} from "./dates.ts"

export type Range = {
  start: number
  end: number
  bar: "day" | "hour"
  buckets: Array<Bucket>
  basis: Basis
  span: Span
  /** Periods back from the current one (-1 = the one before). */
  offset: number
}

/**
 * Where the range starts and ends (ms, inclusive). A rolling range ends now, or, stepped back
 * `offset` lengths, at the end of the same span earlier (days align to midnight, a day of hours
 * to the hour). A calendar range starts at midnight or that Monday. No range is longer than
 * `MAX_WINDOW_MS`: a rolling 30 days that spans a clock change would otherwise run over.
 */
function bounds(basis: Basis, span: Span, now: number, offset: number) {
  if (basis === "relative") {
    const days = span === "week" ? 7 : 30
    const start =
      span === "day"
        ? startOfHour(now) - 23 * HOUR + offset * 24 * HOUR
        : startOfDay(now, 1 - days + offset * days)
    if (offset === 0) {
      return { start: Math.max(start, now - MAX_WINDOW_MS), end: now }
    }
    const end = span === "day" ? start + 24 * HOUR - 1 : startOfDay(start, days) - 1
    return { start, end: Math.min(end, start + MAX_WINDOW_MS) }
  }
  const start = span === "day" ? startOfDay(now, offset) : weekStart(now, offset)
  const after = startOfDay(start, span === "day" ? 1 : 7)
  return { start, end: offset === 0 ? now : after - 1 }
}

/**
 * The bars behind the chart and the time window the view covers. The current period ends at
 * `now`; one `offset` back (-1 = the one before) covers the whole period. Month and week are daily bars, day is hourly bars. Rolling counts back 30 days,
 * 7 days or 24 hours; calendar starts at the 1st, that Monday or midnight.
 */
export function rangeFor(basis: Basis, span: Span, now: number, offset = 0): Range {
  const { start, end } = bounds(basis, span, now, offset)
  const buckets: Array<Bucket> = []
  if (span === "day") {
    for (let at = start; at <= end; at += HOUR) {
      const hour = pad(new Date(at).getHours())
      buckets.push({
        start: at,
        end: at + HOUR,
        label: hour,
        title: `${shortDate(at)} ${hour}:00`,
      })
    }
  } else {
    for (let at = startOfDay(start); at <= end; at = startOfDay(at, 1)) {
      const d = new Date(at)
      const day = WEEKDAYS[weekday(at)]
      buckets.push({
        start: at,
        end: startOfDay(at, 1),
        label:
          span === "week" ? day : d.getDate() === 1 ? MONTHS[d.getMonth()] : String(d.getDate()),
        title: `${day} ${shortDate(at)}`,
      })
    }
  }
  return {
    start,
    end,
    bar: span === "day" ? "hour" : "day",
    buckets,
    basis,
    span,
    offset,
  }
}
