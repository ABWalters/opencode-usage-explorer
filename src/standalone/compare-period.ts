import { DAY } from "../shared/time.ts"
import type { CompareHead } from "../model/compare.ts"
import { dateAt, resolvePeriod, shiftDate, UsageArgumentError } from "./period.ts"
import type { ResolvedPeriod } from "./period.ts"

/** What `--vs` names: the same number of days just before period A, or a range of dates. */
export type Vs = { kind: "previous" } | { kind: "range"; from: string; to: string }

/** Period A is the period of the normal options; period B is the one `--vs` names. */
export type Comparison = { vs: "previous" | "range"; a: ResolvedPeriod; b: ResolvedPeriod }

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

function dayCount(from: string, to: string): number {
  const span = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)
  return Math.round(span / DAY) + 1
}

/**
 * The length of a period in days. A rolling period is its requested days; a dated period counts
 * its local calendar dates, so a daylight-saving change does not shorten a day.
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
 * cannot be compared with `previous`. Both periods must fit `maxDays`, as usage limits do.
 */
export function resolveComparison(
  a: ResolvedPeriod,
  vs: Vs,
  maxDays: number,
  now: number,
): Comparison {
  if (vs.kind === "range") {
    const b = resolvePeriod({ from: vs.from, to: vs.to, tz: a.timeZone }, now, maxDays)
    return { vs: "range", a, b }
  }
  if (a.kind === "all") {
    throw new UsageArgumentError(
      "--vs previous needs a period with a start: --last, --this-week or --from/--to. Use --vs <from>..<to> with --all.",
    )
  }
  const days = daysIn(a)
  if (a.kind === "last") {
    const to = a.from - 1
    const from = to + 1 - days * DAY
    if (from < 0) {
      throw new UsageArgumentError(
        "The comparison period starts before 1970, when OpenCode's history begins. Choose a shorter period.",
      )
    }
    const b = {
      from,
      to,
      fromDate: dateAt(from, a.timeZone),
      toDate: dateAt(to, a.timeZone),
      timeZone: a.timeZone,
      kind: a.kind,
    }
    return { vs: "previous", a, b }
  }
  const b = resolvePeriod(
    {
      from: shiftDate(a.fromDate, -days),
      to: shiftDate(a.fromDate, -1),
      tz: a.timeZone,
    },
    now,
    maxDays,
  )
  return { vs: "previous", a, b }
}

const spanOf = (period: ResolvedPeriod) => ({
  from: period.fromDate,
  to: period.toDate,
  timeZone: period.timeZone,
  days: daysIn(period),
})

/** The periods and their lengths, for the `compare` block and the text header. */
export function comparisonHead(comparison: Comparison): CompareHead {
  const a = spanOf(comparison.a)
  const b = spanOf(comparison.b)
  return { vs: comparison.vs, a, b, equalLength: a.days === b.days }
}
