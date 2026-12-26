import type { Basis, Period, ShortHours, Span } from "./period.ts"
import { DAY, HOUR, MAX_WINDOW_MS } from "../shared/time.ts"
import type { Bucket } from "./buckets.ts"
import { zoneOf } from "./zone.ts"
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
  basis: Basis | "duration" | "custom"
  span: Span | "hour" | "custom"
  /** Periods back from the current one (-1 = the one before). */
  offset: number
  hours?: ShortHours
}
type RangeBounds = Pick<Range, "start" | "end" | "bar">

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

/** Resolve all period choices into the existing inclusive range and bar model. */
export function rangeForPeriod(period: Period, now: number): Range {
  if (period.basis === "relative" || period.basis === "calendar") {
    return rangeFor(period.basis, period.span, now, period.offset)
  }

  const { start, end, bar } = rangeBoundsForPeriod(period, now)
  return {
    start,
    end,
    bar,
    buckets: bucketsFor(start, end, bar),
    basis: period.basis,
    span: period.span,
    offset: period.offset,
    ...(period.basis === "duration" ? { hours: period.hours } : {}),
  }
}

/** Bounds-only version for requests; it does not calculate the chart's bucket list. */
export function rangeBoundsForPeriod(period: Period, now: number): RangeBounds {
  if (period.basis === "relative" || period.basis === "calendar") {
    const { start, end } = bounds(period.basis, period.span, now, period.offset)
    return { start, end, bar: period.span === "day" ? "hour" : "day" }
  }
  if (period.basis === "duration") {
    const length = period.hours * HOUR
    const rolling = period.offset === 0 && period.fixedEnd === undefined
    const endExclusive = period.fixedEnd ?? now + period.offset * length
    const start = rolling ? now - length : endExclusive - length
    return { start, end: rolling ? now : endExclusive - 1, bar: "hour" }
  }
  if (period.basis !== "custom") {
    throw new Error(`Unknown period basis: ${period.basis}`)
  }
  const end = period.end - 1
  return {
    start: period.start,
    end,
    bar: period.end - period.start <= DAY ? "hour" : "day",
  }
}

/** Visible validation for an end-exclusive custom range. */
export function customRangeProblem(
  start: number | null,
  end: number | null,
  now: number,
): string | undefined {
  if (start === null) {
    return "Choose a start date and time."
  }
  if (end === null) {
    return "Choose an end date and time."
  }
  if (end <= start) {
    return "The end must be later than the start."
  }
  if (end - 1 > now) {
    return "The end cannot be in the future."
  }
  if (end - start > MAX_WINDOW_MS) {
    return "This range is longer than 30 days. Shorten the start date."
  }
  return undefined
}

/**
 * Buckets with the same local boundaries as the server, without scanning quarter-hour instants.
 */
function bucketsFor(start: number, end: number, bar: "hour" | "day"): Array<Bucket> {
  const zone = zoneOf()
  const starts = new Set<number>()
  let dayStart = zone.dayStart(start)
  while (dayStart <= end) {
    if (bar === "day") {
      starts.add(dayStart)
    } else {
      const nextDay = zone.dayStart(dayStart + 26 * HOUR)
      for (let at = dayStart; at < nextDay; at += HOUR) {
        if (at + HOUR > start && at <= end) {
          starts.add(at)
        }
      }
    }
    const nextDay = zone.dayStart(dayStart + 26 * HOUR)
    if (nextDay <= dayStart) {
      break
    }
    dayStart = nextDay
  }
  if (bar === "day") {
    starts.add(zone.dayStart(end))
  } else {
    const day = zone.dayStart(end)
    starts.add(day + Math.floor((end - day) / HOUR) * HOUR)
  }
  const ordered = [...starts].sort((a, b) => a - b)
  return ordered.map((at, index) => {
    const d = new Date(at)
    const hour = pad(d.getHours())
    const next = ordered[index + 1]
    return {
      start: at,
      end: next ?? (bar === "hour" ? at + HOUR : zone.dayStart(at + 26 * HOUR)),
      label:
        bar === "hour"
          ? hour
          : d.getDate() === 1
            ? (MONTHS[d.getMonth()] ?? String(d.getDate()))
            : String(d.getDate()),
      title:
        bar === "hour"
          ? `${shortDate(at)} ${hour}:00`
          : `${WEEKDAYS[weekday(at)]} ${shortDate(at)}`,
    }
  })
}
