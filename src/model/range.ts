import type { Basis, Span } from "../types.ts"
import { HOUR } from "../shared/time.ts"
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
  buckets: Bucket[]
  /** What the range is called in copy, lower case. */
  name: string
}

const NAMES: Record<Basis, Record<Span, string>> = {
  relative: { month: "last 30 days", week: "last 7 days", day: "last 24 hours" },
  calendar: { month: "this month", week: "this week", day: "today" },
}
const UNIT: Record<Span, string> = { month: "month", week: "week", day: "day" }

/** A calendar period that is over: "yesterday", "last week", "3 months ago". */
function pastName(span: Span, offset: number): string {
  if (offset === -1) return span === "day" ? "yesterday" : `last ${UNIT[span]}`
  return `${-offset} ${UNIT[span]}s ago`
}

/** Where the range starts and ends (ms, inclusive). Only calendar ranges can lie in the past. */
function bounds(basis: Basis, span: Span, now: number, offset: number) {
  if (basis === "relative") {
    const start =
      span === "day" ? startOfHour(now) - 23 * HOUR : startOfDay(now, span === "week" ? -6 : -29)
    return { start, end: now }
  }
  const d = new Date(now)
  const month = (n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1).getTime()
  const start =
    span === "day"
      ? startOfDay(now, offset)
      : span === "week"
        ? weekStart(now, offset)
        : month(offset)
  const after =
    span === "day"
      ? startOfDay(start, 1)
      : span === "week"
        ? startOfDay(start, 7)
        : month(offset + 1)
  return { start, end: offset === 0 ? now : after - 1 }
}

/**
 * The bars behind the chart and the time window the view covers. Rolling ranges and the current
 * calendar period end at `now`; a calendar period `offset` back (-1 = the one before) covers the
 * whole period. Month and week are daily bars, day is hourly bars. Rolling counts back 30 days,
 * 7 days or 24 hours; calendar starts at the 1st, that Monday or midnight.
 */
export function rangeFor(basis: Basis, span: Span, now: number, offset = 0): Range {
  const { start, end } = bounds(basis, span, now, basis === "calendar" ? offset : 0)
  const buckets: Bucket[] = []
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
    for (let at = start; at <= end; at = startOfDay(at, 1)) {
      const d = new Date(at)
      const day = WEEKDAYS[weekday(at)] as string
      buckets.push({
        start: at,
        end: startOfDay(at, 1),
        label:
          span === "week"
            ? day
            : d.getDate() === 1
              ? (MONTHS[d.getMonth()] as string)
              : String(d.getDate()),
        title: `${day} ${shortDate(at)}`,
      })
    }
  }
  const past = basis === "calendar" && offset < 0
  return {
    start,
    end,
    bar: span === "day" ? "hour" : "day",
    buckets,
    name: past ? pastName(span, offset) : NAMES[basis][span],
  }
}
