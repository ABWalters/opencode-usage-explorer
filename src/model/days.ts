import type { Dataset, Day, Metric } from "../types.ts"
import { startOfDay, weekday } from "./dates.ts"
import { rowTokens } from "./rows.ts"

export type { Day } from "../types.ts"

export const dayValue = (d: Day, metric: Metric) => (metric === "cost" ? d.cost : d.tokens)

/** Every calendar day from the session's first message to its last, empty ones included. */
export function daysOf(ds: Dataset): Day[] {
  if (!ds.rows.length) return []
  const byDay = new Map<number, Day>()
  for (const r of ds.rows) {
    const start = startOfDay(r.t)
    const end = startOfDay(r.t, 1)
    const d = byDay.get(start) ?? emptyDay(start)
    d.active = true
    d.cost += r.cost
    d.tokens += rowTokens(r)
    d.messages++
    d.first = d.messages === 1 ? r.t : Math.min(d.first, r.t)
    d.last = Math.max(d.last, Math.min(r.e, end))
    byDay.set(start, d)
  }
  const out: Day[] = []
  const lastDay = Math.max(...byDay.keys())
  for (let s = Math.min(...byDay.keys()); s <= lastDay; s = startOfDay(s, 1))
    out.push(byDay.get(s) ?? emptyDay(s))
  return out
}

const emptyDay = (start: number): Day => ({
  start,
  end: startOfDay(start, 1),
  active: false,
  cost: 0,
  tokens: 0,
  messages: 0,
  first: start,
  last: start,
})

/** The day the view opens on: the latest one with activity. */
export const latestActive = (days: Day[]): Day | undefined =>
  [...days].reverse().find((d) => d.active)

/** The nearest active day before (-1) or after (1) `at`, which may itself be an empty day. */
export function activeNear(days: Day[], at: number, dir: -1 | 1): Day | undefined {
  return dir < 0
    ? [...days].reverse().find((d) => d.active && d.start < at)
    : days.find((d) => d.active && d.start > at)
}

/** Days grouped into Monday-to-Sunday weeks; the first and last week may be partial. */
export function weeksOf(days: Day[]): Day[][] {
  const weeks: Day[][] = []
  for (const d of days) {
    const week = weeks[weeks.length - 1]
    const first = week?.[0]
    if (week && first && startOfDay(first.start, -weekday(first.start)) === weekStart(d.start))
      week.push(d)
    else weeks.push([d])
  }
  return weeks
}

const weekStart = (ms: number) => startOfDay(ms, -weekday(ms))
