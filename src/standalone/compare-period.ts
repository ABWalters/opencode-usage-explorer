import { DAY } from "../shared/time.ts"
import type { CompareHead, Span } from "../model/compare.ts"
import { dateAt, dayCount, resolvePeriod, shiftDate, UsageArgumentError } from "./period.ts"
import type { ResolvedPeriod } from "./period.ts"

/** What `--vs` names: the same number of days just before period A, or a range of dates. */
export type Vs = { kind: "previous" } | { kind: "range"; from: string; to: string }

/** Period A is the period of the normal options; period B is the one `--vs` names. */
export type Comparison = {
  vs: "previous" | "range"
  a: ResolvedPeriod
  b: ResolvedPeriod
  now: number
}

const VS_HINT =
  "--vs needs previous, or two dates as YYYY-MM-DD..YYYY-MM-DD, for example --vs 2026-01-01..2026-01-07."

export function parseVs(value: string | undefined): Vs | undefined {
  if (value === undefined) {
    return undefined
  }
  if (value === "previous") {
    return { kind: "previous" }
  }
  const match = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(value)
  if (match?.[1] === undefined || match[2] === undefined) {
    throw new UsageArgumentError(VS_HINT)
  }
  return { kind: "range", from: match[1], to: match[2] }
}

/**
 * A period's length in days. A rolling period has its requested days; a dated period counts its
 * local calendar dates.
 */
function daysIn(period: ResolvedPeriod): number {
  if (period.kind === "last") {
    return Math.round((period.to + 1 - period.from) / DAY)
  }
  return dayCount(period.fromDate, period.toDate)
}

/**
 * Period B for `--vs`. `previous` is the same number of days that end just before A starts, so a
 * `--this-week` period is compared with the days before its Monday. `--all` has no start, so it
 * cannot be compared with `previous`. A range is checked first and named as `--vs` when reversed.
 * Both periods must fit `maxDays`, counted in calendar dates for dated periods.
 */
export function resolveComparison(
  a: ResolvedPeriod,
  vs: Vs,
  maxDays: number,
  now: number,
): Comparison {
  if (vs.kind === "range") {
    if (vs.from > vs.to) {
      throw new UsageArgumentError(
        `--vs ${vs.from}..${vs.to} is reversed: its first date must be on or before its second. Swap the two dates.`,
      )
    }
    const b = resolvePeriod({ from: vs.from, to: vs.to, tz: a.timeZone }, now, maxDays)
    return { vs: "range", a, b, now }
  }
  if (a.kind === "all") {
    throw new UsageArgumentError(
      "--vs previous needs a period with a start: --last, --this-week or --from/--to. Use --vs <from>..<to> with --all.",
    )
  }
  if (a.kind === "last") {
    const to = a.from - 1
    const from = to + 1 - daysIn(a) * DAY
    if (from < 0) {
      throw new UsageArgumentError(
        "The comparison period starts before 1970, when OpenCode's history begins. Choose a shorter period.",
      )
    }
    const b: ResolvedPeriod = {
      from,
      to,
      fromDate: dateAt(from, a.timeZone),
      toDate: dateAt(to, a.timeZone),
      timeZone: a.timeZone,
      kind: "previous",
    }
    return { vs: "previous", a, b, now }
  }
  const days = daysIn(a)
  const b = resolvePeriod(
    { from: shiftDate(a.fromDate, -days), to: shiftDate(a.fromDate, -1), tz: a.timeZone },
    now,
    maxDays,
  )
  return { vs: "previous", a, b: { ...b, kind: "previous" }, now }
}

const iso = (ms: number) => new Date(ms).toISOString()

/**
 * A period is partial when its last day is not over: its last local date is today or later. A
 * rolling or all-history period ends at now by definition, so it is never partial. A
 * `--this-week` period ends on its Sunday.
 */
function isPartial(period: ResolvedPeriod, now: number): boolean {
  if (period.kind === "last" || period.kind === "all") {
    return false
  }
  const lastDate = period.kind === "this-week" ? shiftDate(period.fromDate, 6) : period.toDate
  return lastDate >= dateAt(now, period.timeZone)
}

function spanOf(period: ResolvedPeriod, days: number, now: number): Span {
  return {
    kind: period.kind,
    from: period.fromDate,
    to: period.toDate,
    start: iso(period.from),
    end: iso(period.to),
    timeZone: period.timeZone,
    days,
    partial: isPartial(period, now),
  }
}

/** The local dates that both periods cover, when the two overlap in time. */
function overlapOf(comparison: Comparison): { from: string; to: string } | null {
  const from = Math.max(comparison.a.from, comparison.b.from)
  const to = Math.min(comparison.a.to, comparison.b.to)
  if (from > to) {
    return null
  }
  const zone = comparison.a.timeZone
  return { from: dateAt(from, zone), to: dateAt(to, zone) }
}

/**
 * The periods, their lengths, and what they share. B's length equals A's for `previous`, so it is
 * not counted again; a dated range counts its own dates.
 */
export function comparisonHead(comparison: Comparison): CompareHead {
  const aDays = daysIn(comparison.a)
  const bDays = comparison.vs === "previous" ? aDays : daysIn(comparison.b)
  const a = spanOf(comparison.a, aDays, comparison.now)
  const b = spanOf(comparison.b, bDays, comparison.now)
  return {
    vs: comparison.vs,
    a,
    b,
    equalLength: aDays === bDays && !a.partial && !b.partial,
    overlap: overlapOf(comparison),
  }
}
