import { DAY } from "../shared/time.ts"
import { zoneOf } from "../model/zone.ts"

/** `previous` is a comparison period B, the days before period A (see compare-period.ts). */
type PeriodKind = "last" | "this-week" | "dates" | "all" | "previous"
export type ResolvedPeriod = {
  from: number
  to: number
  fromDate: string
  toDate: string
  timeZone: string
  kind: PeriodKind
}

export class UsageArgumentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "UsageArgumentError"
  }
}

function validDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new UsageArgumentError(`Invalid date "${value}"; expected YYYY-MM-DD.`)
  }
  const [year, month, day] = value.split("-").map(Number)
  const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== (month ?? 1) - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new UsageArgumentError(`Invalid date "${value}"; expected a real calendar date.`)
  }
  return value
}

function localParts(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ms)
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]))
}

/** The local calendar date of an instant in a zone, as YYYY-MM-DD. */
export function dateAt(ms: number, timeZone: string): string {
  const values = localParts(ms, timeZone)
  return `${values.year}-${values.month}-${values.day}`
}

/**
 * The number of calendar dates from `from` to `to`, both included. Counting dates, not
 * milliseconds, keeps a daylight-saving day from adding an hour to a period's length.
 */
export function dayCount(from: string, to: string): number {
  const span = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)
  return Math.round(span / DAY) + 1
}

function startOfDate(date: string, zone: ReturnType<typeof zoneOf>): number {
  const [year, month, day] = date.split("-").map(Number)
  const midnight = Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)
  const end = midnight + DAY
  const probe = 6 * 60 * 60 * 1000
  const startProbe = midnight - 36 * 60 * 60 * 1000
  const endProbe = end + 36 * 60 * 60 * 1000
  const offsetAt = (at: number) => {
    const values = localParts(at, zone.timeZone)
    const wall = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second),
    )
    return wall - Math.floor(at / 1000) * 1000
  }
  // Six-hour probes assume no pair of offset changes occurs inside one probe interval.
  const transitions: Array<number> = []
  let left = startProbe
  let leftOffset = offsetAt(left)
  while (left < endProbe) {
    const right = Math.min(left + probe, endProbe)
    const rightOffset = offsetAt(right)
    if (leftOffset !== rightOffset) {
      let low = left
      let high = right
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2)
        if (offsetAt(mid) === leftOffset) {
          low = mid
        } else {
          high = mid
        }
      }
      transitions.push(high)
    }
    left = right
    leftOffset = rightOffset
  }
  const bounds = [startProbe, ...transitions, endProbe]
  let first: number | undefined
  for (let index = 0; index < bounds.length - 1; index++) {
    const intervalStart = bounds[index] ?? startProbe
    const intervalEnd = bounds[index + 1] ?? endProbe
    const offset = offsetAt(intervalStart)
    const overlapStart = Math.max(intervalStart, midnight - offset)
    const overlapEnd = Math.min(intervalEnd, end - offset)
    if (overlapStart < overlapEnd && (first === undefined || overlapStart < first)) {
      first = overlapStart
    }
  }
  if (first === undefined) {
    throw new UsageArgumentError(`The local date ${date} does not exist in ${zone.timeZone}.`)
  }
  return first
}

/** The calendar date `days` after `date`, as YYYY-MM-DD; a negative count goes back. */
export function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number)
  const next = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days))
  return [
    next.getUTCFullYear().toString().padStart(4, "0"),
    (next.getUTCMonth() + 1).toString().padStart(2, "0"),
    next.getUTCDate().toString().padStart(2, "0"),
  ].join("-")
}

function nextExistingDateStart(date: string, zone: ReturnType<typeof zoneOf>): number {
  let candidate = date
  for (let skipped = 0; skipped < 370; skipped++) {
    candidate = shiftDate(candidate, 1)
    try {
      return startOfDate(candidate, zone)
    } catch (error) {
      if (!(error instanceof UsageArgumentError) || !error.message.includes("does not exist")) {
        throw error
      }
    }
  }
  throw new UsageArgumentError(`No local date after ${date} exists in ${zone.timeZone}.`)
}

function zoneNamed(name: string | undefined) {
  if (!name) {
    return zoneOf(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")
  }
  try {
    const timeZone = new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone
    if (!timeZone) {
      throw new Error()
    }
    return zoneOf(timeZone)
  } catch {
    throw new UsageArgumentError(`Invalid time zone "${name}"; expected an IANA time zone.`)
  }
}

/**
 * `maxDays` is the longest period allowed, in days; the usage command keeps 30. `all` covers
 * every date from the start of history (the caller narrows its start to the store's first row).
 */
export function resolvePeriod(
  input: {
    last?: string
    thisWeek?: boolean
    from?: string
    to?: string
    tz?: string
    all?: boolean
  },
  now = Date.now(),
  maxDays = 30,
): ResolvedPeriod {
  const selected =
    Number(input.last !== undefined) +
    Number(input.thisWeek) +
    Number(input.from !== undefined || input.to !== undefined) +
    Number(input.all === true)
  if (selected > 1 || (input.from === undefined) !== (input.to === undefined)) {
    const last = Number.isFinite(maxDays) ? `<1d..${maxDays}d>` : "<Nd>"
    throw new UsageArgumentError(
      `Choose one period: --last ${last}, --this-week, --all, or both --from and --to.`,
    )
  }
  const zone = zoneNamed(input.tz)
  let from: number
  let to = now
  let kind: PeriodKind
  if (input.from !== undefined && input.to !== undefined) {
    const fromDate = validDate(input.from)
    const toDate = validDate(input.to)
    if (fromDate > toDate) {
      throw new UsageArgumentError("--from must be on or before --to.")
    }
    from = startOfDate(fromDate, zone)
    startOfDate(toDate, zone)
    to = nextExistingDateStart(toDate, zone) - 1
    kind = "dates"
  } else if (input.thisWeek) {
    const today = dateAt(now, zone.timeZone)
    const [year, month, day] = today.split("-").map(Number)
    const weekday = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)).getUTCDay()
    const monday = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) - ((weekday + 6) % 7)))
    const mondayDate = [
      monday.getUTCFullYear().toString().padStart(4, "0"),
      (monday.getUTCMonth() + 1).toString().padStart(2, "0"),
      monday.getUTCDate().toString().padStart(2, "0"),
    ].join("-")
    from = startOfDate(mondayDate, zone)
    kind = "this-week"
  } else if (input.all) {
    from = 0
    kind = "all"
  } else {
    const match = /^([1-9]\d*)d$/.exec(input.last ?? "7d")
    const days = match ? Number(match[1]) : 0
    if (!match || days > maxDays) {
      throw new UsageArgumentError(
        Number.isFinite(maxDays)
          ? `--last must be a whole-day duration from 1d through ${maxDays}d.`
          : "--last must be a whole-day duration, such as 7d.",
      )
    }
    from = now - days * DAY
    kind = "last"
  }
  // OpenCode's history starts in 1970; an older start is a bad period, not a date to compute.
  if (!(from >= 0)) {
    throw new UsageArgumentError(
      "The period starts before 1970, when OpenCode's history begins. Choose a shorter period.",
    )
  }
  // A rolling period is exact days. A dated one is counted in calendar dates, so a 90-day period
  // that crosses a daylight-saving change is still 90 days.
  const days =
    kind === "last"
      ? (to - from) / DAY
      : dayCount(dateAt(from, zone.timeZone), dateAt(to, zone.timeZone))
  if (to < from || days > maxDays) {
    throw new UsageArgumentError(`The requested period exceeds the ${maxDays}-day usage limit.`)
  }
  return {
    from,
    to,
    fromDate: dateAt(from, zone.timeZone),
    toDate: dateAt(to, zone.timeZone),
    timeZone: zone.timeZone,
    kind,
  }
}
