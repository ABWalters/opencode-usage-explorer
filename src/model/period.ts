import { MONTHS, shortDate, stamp } from "./dates.ts"
import { rangeFor } from "./range.ts"

/** Whether a range counts back from now (relative) or starts at the calendar boundary. */
export type Basis = "relative" | "calendar"
/** The length of the range: a month, a week or a day. */
export type Span = "month" | "week" | "day"

/** What the period pill picks: how to count, how long, and how many calendar periods back. */
export type Period = { basis: Basis; span: Span; offset: number }

/** Rolling week: the last 7 days, ending now. */
export const DEFAULT_PERIOD: Period = { basis: "relative", span: "week", offset: 0 }

/** The pill's two menu groups, in order, each with its three spans (short to long). */
export const PERIOD_GROUPS: { basis: Basis; title: string; label: string }[] = [
  { basis: "relative", title: "Rolling · ends now", label: "Rolling" },
  { basis: "calendar", title: "Calendar · fixed dates", label: "Calendar" },
]
export const PERIOD_SPANS: Span[] = ["day", "week", "month"]

/** Rolling ranges end now and do not step; calendar ranges step one span at a time. */
export const canStepBack = (p: Period) => p.basis === "calendar"
/** There is nothing after the current calendar period. */
export const canStepForward = (p: Period) => p.basis === "calendar" && p.offset < 0

/** One calendar span back (-1) or forward (+1); rolling and the current period stay put. */
export function stepPeriod(p: Period, dir: -1 | 1): Period {
  if (dir < 0 ? !canStepBack(p) : !canStepForward(p)) return p
  return { ...p, offset: p.offset + dir }
}

export const samePeriod = (a: Period, b: Period) =>
  a.basis === b.basis && a.span === b.span && a.offset === b.offset

type PeriodLabel = { name: string; dates: string; text: string }

/** "Last 7 days · 20 – 26 Nov": the name and the real dates behind it. */
export function periodLabel(p: Period, now: number): PeriodLabel {
  const r = rangeFor(p.basis, p.span, now, p.offset)
  const name = r.name.charAt(0).toUpperCase() + r.name.slice(1)
  const a = new Date(r.start)
  const b = new Date(r.end)
  let dates: string
  if (p.span === "day") {
    dates = p.basis === "relative" ? `${stamp(r.start)} – ${stamp(r.end)}` : shortDate(r.start)
  } else if (p.span === "month" && p.basis === "calendar" && p.offset < 0) {
    dates = `${MONTHS[a.getMonth()]} ${a.getFullYear()}`
  } else if (a.getDate() === b.getDate() && a.getMonth() === b.getMonth()) {
    dates = shortDate(r.end)
  } else {
    dates =
      a.getMonth() === b.getMonth()
        ? `${a.getDate()} – ${shortDate(r.end)}`
        : `${shortDate(r.start)} – ${shortDate(r.end)}`
  }
  return { name, dates, text: `${name} · ${dates}` }
}
