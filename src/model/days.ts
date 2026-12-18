import type { Dataset } from "./dataset.ts"
import type { Day } from "../wire/session.ts"
import { weekStart } from "./dates.ts"
import { DAY } from "../shared/time.ts"
import { zoneOf } from "./zone.ts"
import { rowTokens } from "./rows.ts"

export type { Day } from "../wire/session.ts"

/** Every calendar day from the session's first message to its last, empty ones included. */
export function daysOf(ds: Dataset, zone = zoneOf()): Array<Day> {
  // 36 hours after a local midnight is always inside the next day, whatever the clocks did.
  const nextDay = (start: number) => zone.dayStart(start + 1.5 * DAY)
  if (!ds.rows.length) {
    return []
  }
  const byDay = new Map<number, Day>()
  for (const r of ds.rows) {
    const start = zone.dayStart(r.t)
    const end = nextDay(start)
    const d = byDay.get(start) ?? emptyDay(start, end)
    d.active = true
    d.cost += r.cost
    d.tokens += rowTokens(r)
    d.messages++
    d.first = d.messages === 1 ? r.t : Math.min(d.first, r.t)
    d.last = Math.max(d.last, Math.min(r.e, end))
    byDay.set(start, d)
  }
  const out: Array<Day> = []
  const lastDay = Math.max(...byDay.keys())
  for (let s = Math.min(...byDay.keys()); s <= lastDay; s = nextDay(s)) {
    out.push(byDay.get(s) ?? emptyDay(s, nextDay(s)))
  }
  return out
}

const emptyDay = (start: number, end: number): Day => ({
  start,
  end,
  active: false,
  cost: 0,
  tokens: 0,
  messages: 0,
  first: start,
  last: start,
})

/** The day the view opens on: the latest one with activity. */
export const latestActive = (days: Array<Day>): Day | undefined =>
  [...days].reverse().find((d) => d.active)

/** The nearest active day before (-1) or after (1) `at`, which may itself be an empty day. */
export function activeNear(days: Array<Day>, at: number, dir: -1 | 1): Day | undefined {
  return dir < 0
    ? [...days].reverse().find((d) => d.active && d.start < at)
    : days.find((d) => d.active && d.start > at)
}

/** Days grouped into Monday-to-Sunday weeks; the first and last week may be partial. */
export function weeksOf(days: Array<Day>): Array<Array<Day>> {
  const weeks: Array<Array<Day>> = []
  for (const d of days) {
    const week = weeks.at(-1)
    const first = week?.[0]
    if (week && first && weekStart(first.start) === weekStart(d.start)) {
      week.push(d)
    } else {
      weeks.push([d])
    }
  }
  return weeks
}
