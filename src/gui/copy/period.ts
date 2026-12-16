import {
  type Basis,
  type Period,
  PERIOD_BASES,
  periodDates,
  type Span,
} from "../../model/period.ts"
import type { Range } from "../../model/range.ts"

const NAMES: Record<Basis, Record<Span, string>> = {
  relative: { month: "last 30 days", week: "last 7 days", day: "last 24 hours" },
  calendar: { month: "this month", week: "this week", day: "today" },
}
const UNIT: Record<Span, string> = { month: "month", week: "week", day: "day" }

/** What a range is called, lower case: "last 7 days", "this week", "yesterday", "3 months ago". */
export function rangeName(range: Pick<Range, "basis" | "span" | "offset">): string {
  const { basis, span, offset } = range
  if (basis === "relative" || offset >= 0) return NAMES[basis][span]
  if (offset === -1) return span === "day" ? "yesterday" : `last ${UNIT[span]}`
  return `${-offset} ${UNIT[span]}s ago`
}

const GROUP: Record<Basis, { title: string; label: string }> = {
  relative: { title: "Rolling · ends now", label: "Rolling" },
  calendar: { title: "Calendar · fixed dates", label: "Calendar" },
}

/** The pill's menu groups, in order: a heading and a label for each basis. */
export const PERIOD_GROUPS: { basis: Basis; title: string; label: string }[] = PERIOD_BASES.map(
  (basis) => ({ basis, ...GROUP[basis] }),
)

type PeriodLabel = { name: string; dates: string; text: string }

/** "Last 7 days · 20 – 26 Nov": the name and the real dates behind it. */
export function periodLabel(p: Period, now: number): PeriodLabel {
  const raw = rangeName(p)
  const name = raw.charAt(0).toUpperCase() + raw.slice(1)
  const dates = periodDates(p, now)
  return { name, dates, text: `${name} · ${dates}` }
}
