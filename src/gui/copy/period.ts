import { PERIOD_BASES, periodDates } from "../../model/period.ts"
import type { Basis, Period, Span } from "../../model/period.ts"
import type { Range } from "../../model/range.ts"

const ROLLING: Record<Span, string> = {
  month: "last 30 days",
  week: "last 7 days",
  day: "last 24 hours",
}
/** A rolling period that has stepped back no longer ends now: just its length. */
const STEPPED: Record<Span, string> = { month: "30 days", week: "7 days", day: "24 hours" }
/** A calendar period is a day or a week; a calendar month is never offered (it can pass 30 days). */
const calendarName = (span: Span) => (span === "day" ? "today" : "this week")
/** The spans the named periods above cover; a duration or custom range has another span. */
const isSpan = (span: Range["span"]): span is Span =>
  span === "month" || span === "week" || span === "day"

/** What a range is called, lower case: "last 7 days", "this week", "yesterday", "3 months ago". */
export function rangeName(range: Pick<Range, "basis" | "span" | "offset" | "hours">): string {
  const { basis, span, offset } = range
  if (basis === "custom") {
    return "custom range"
  }
  if (basis === "duration") {
    const hours = "hours" in range ? range.hours : 1
    const length = `${hours} ${hours === 1 ? "hour" : "hours"}`
    return offset < 0 ? length : `last ${length}`
  }
  if (basis === "relative" && isSpan(span)) {
    return offset < 0 ? STEPPED[span] : ROLLING[span]
  }
  if (offset >= 0 && isSpan(span)) {
    return calendarName(span)
  }
  if (offset === -1) {
    return span === "day" ? "yesterday" : "last week"
  }
  return `${-offset} ${span === "day" ? "day" : "week"}s ago`
}

const GROUP: Record<Basis, { title: string; label: string }> = {
  relative: { title: "Rolling · ends now", label: "Rolling" },
  calendar: { title: "Calendar · fixed dates", label: "Calendar" },
}

/** The pill's menu groups, in order: a heading and a label for each basis. */
export const PERIOD_GROUPS: Array<{ basis: Basis; title: string; label: string }> =
  PERIOD_BASES.map((basis) => ({ basis, ...GROUP[basis] }))

type PeriodLabel = { name: string; dates: string; text: string }

/** "Last 7 days · 20 – 26 Nov": the name and the real dates behind it. */
export function periodLabel(p: Period, now: number): PeriodLabel {
  const raw = rangeName(p)
  const name = raw.charAt(0).toUpperCase() + raw.slice(1)
  const dates = periodDates(p, now)
  return { name, dates, text: `${name} · ${dates}` }
}
