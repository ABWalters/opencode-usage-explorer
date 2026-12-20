import type { Metric } from "./unit.ts"
import { valueOf } from "./unit.ts"
import type { SessionListItem } from "../wire/sessions.ts"
import { packRows } from "./pack.ts"

/**
 * The Session view's map: which blocks a period or a selected day draws, where each block sits,
 * and which sessions a hovered day lights. All pure. The sessions read already holds each listed
 * session's per-day usage, so nothing here reads more data.
 */

/** One listed session. */
type MapItem = {
  id: string
  title: string
  value: number
  model: number
  first: number
}

/** A session's usage on one local day (its `days` entry), 0 when it had none that day. */
function dayValue(s: SessionListItem, day: number, metric: Metric): number {
  const d = s.days.find((x) => x.day === day)
  return d ? valueOf(d, metric) : 0
}

/** The ranked sessions in the selected period, and their total usage. */
export type MapSource = { blocks: Array<MapItem>; total: number }

/**
 * The caption uses the wire's all-session count, including sessions with no cost in this metric.
 */
export function sessionMapNote(
  drawn: number,
  totalSessions: number,
  metric: Metric,
): string {
  return `${drawn} of ${totalSessions} sessions shown · area = ${metric}`
}

/**
 * The blocks for a period, or for one day. Sessions with usage in the metric, largest first, at most
 * `limit` of them, capped at 20.
 */
export function sessionBlocks(
  sessions: Array<SessionListItem>,
  metric: Metric,
  limit: number,
  day?: { start: number; total: number },
): MapSource {
  const valueOfSession = (s: SessionListItem) =>
    day ? dayValue(s, day.start, metric) : valueOf(s, metric)
  const all = sessions
    .flatMap((s) => {
      const value = valueOfSession(s)
      return value > 0 ? [{ s, value }] : []
    })
    .sort((a, b) => b.value - a.value || a.s.first - b.s.first)
  const blocks = all.slice(0, Math.min(20, limit)).map(({ s, value }) => ({
    id: s.id,
    title: s.title,
    value,
    model: s.model,
    first: s.first,
  }))
  return {
    blocks,
    total: day ? day.total : all.reduce((n, x) => n + x.value, 0),
  }
}

/** The sessions with usage on a local day, as a set of ids: the ones a hovered day lights. */
export function litSessions(sessions: Array<SessionListItem>, day: number): Set<string> {
  return new Set(sessions.flatMap((s) => (s.days.some((d) => d.day === day) ? [s.id] : [])))
}

/** A block's rectangle in px, with its gutter already inset. */
export type Box = MapItem & { left: number; top: number; width: number; height: number }

/** Inset each face by 2 px; each visible slot must fit two title lines and its details. */
const INSET = 2
const MIN_WIDTH = 116
const MIN_HEIGHT = 84

/**
 * Pack the longest ranked prefix whose slots can show a title and details. A field narrower than
 * the minimum width still shows the top session, at the available width.
 */
export function fieldBoxes(source: MapSource, width: number, height: number): Array<Box> {
  const sorted = [...source.blocks].sort((a, b) => b.value - a.value)
  const narrow = width < MIN_WIDTH
  for (let n = Math.min(sorted.length, 20); n > 0; n--) {
    const items = sorted.slice(0, n)
    const tiles = packRows(
      items.map((s) => ({ id: s.id, value: s.value })),
      width,
      height,
    )
    if (
      (n === 1 && narrow) ||
      tiles.every((t) => t.w >= MIN_WIDTH && t.h >= MIN_HEIGHT)
    ) {
      const byId = new Map(items.map((s) => [s.id, s]))
      return tiles.flatMap((t) => {
        const item = byId.get(t.id)
        if (!item) {
          return []
        }
        return [
          {
            ...item,
            left: t.x + INSET,
            top: t.y + INSET,
            width: t.w - INSET * 2,
            height: t.h - INSET * 2,
          },
        ]
      })
    }
  }
  return []
}
