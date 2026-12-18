import { QUARTER } from "../shared/time.ts"
import type { Zone } from "./zone.ts"

/** Tokens and cost of one local day. */
export type DayUsage = { tokens: number; cost: number }

/**
 * The local day a time falls on, by its zone. Memoised per quarter hour: no quarter hour straddles
 * midnight in any zone, so one lookup answers every time in it.
 */
export function dayBuckets(zone: Zone): (t: number) => number {
  const starts = new Map<number, number>()
  return (t) => {
    const quarter = Math.floor(t / QUARTER)
    const known = starts.get(quarter)
    if (known !== undefined) {
      return known
    }
    const day = zone.dayStart(t)
    starts.set(quarter, day)
    return day
  }
}

/** Adds usage to a day, keyed by the day's start in ms. */
export function addDay(days: Map<number, DayUsage>, day: number, tokens: number, cost: number) {
  const d = days.get(day) ?? { tokens: 0, cost: 0 }
  d.tokens += tokens
  d.cost += cost
  days.set(day, d)
}

/** The days that have usage, earliest first, as the wire lists them. */
export function dayList(days: Map<number, DayUsage>) {
  return [...days]
    .sort((a, b) => a[0] - b[0])
    .map(([day, d]) => ({ day, tokens: d.tokens, cost: d.cost }))
}
