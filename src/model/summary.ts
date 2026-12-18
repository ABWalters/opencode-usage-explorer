import type { Dataset } from "./dataset.ts"
import type { Day, SessionDay, SessionDetail, SessionSummary } from "../wire/session.ts"
import { DAYS_MAX } from "../wire/session.ts"
import { bounded } from "./bound.ts"
import { dayDetail } from "./day-slice.ts"
import { daysOf } from "./days.ts"
import { zoneOf } from "./zone.ts"
import { sessionDetail } from "./session-detail.ts"

/**
 * The wire views of one session tree, computed from its rows: the summary (detail and days) and
 * one day's detail. Pure, so the server and the preview share it.
 */

/**
 * The root session's summary: its detail within the list bounds, and every day from first to last.
 * The caller adds the day slices, which come from their own read.
 */
export function summarize(ds: Dataset, tz?: string): Omit<SessionSummary, "slices"> {
  const info = ds.sessions[0]
  const days: Array<Day> = daysOf(ds, zoneOf(tz)).slice(-DAYS_MAX)
  return {
    id: info?.id ?? "",
    title: info?.title ?? "",
    models: ds.models,
    detail: bounded(sessionDetail(ds, 0)),
    days,
  }
}

/** The detail of the messages that started in [from, to), with the models they use. */
export function summarizeDay(ds: Dataset, from: number, to: number): SessionDay {
  const detail: SessionDetail | null = dayDetail(ds, from, to).detail
  return { models: ds.models, detail: bounded(detail) }
}
