import type { Metric } from "./unit.ts"
import { valueOf } from "./unit.ts"
import type { SessionListItem } from "../wire/sessions.ts"
import { packRows } from "./pack.ts"

/**
 * The Session view's map: which blocks a period or a selected day draws, where each block sits,
 * and which sessions a hovered day lights. All pure. The sessions read already holds each listed
 * session's per-day usage, so nothing here reads more data.
 */

/**
 * One block: a listed session, or the usage the map does not draw as a session (`rest`). The rest
 * has no session, so its `first` is 0 and its `model` is -1; neither is read for it.
 */
type MapItem = {
  id: string
  title: string
  value: number
  model: number
  first: number
  rest: boolean
}

/** The id of the rest block. No session has it. */
export const REST_ID = "rest"

/**
 * The rest is drawn only when it is at least this share of the whole the map accounts for; a
 * smaller one is a sliver.
 */
const REST_MIN_SHARE = 0.005

/** A session's usage on one local day (its `days` entry), 0 when it had none that day. */
function dayValue(s: SessionListItem, day: number, metric: Metric): number {
  const d = s.days.find((x) => x.day === day)
  return d ? valueOf(d, metric) : 0
}

/** The sessions the map may draw, and the whole it accounts for: a day's total, or a period's sum. */
export type MapSource = { blocks: Array<MapItem>; total: number }

/**
 * The blocks for a period, or for one day. Sessions with usage in the metric, largest first, at most
 * `limit` of them. For a day, each block is that session's usage on the day, and `total` is the
 * day's total. For a period, `total` is every session's usage, so the sessions beyond the limit
 * are part of the rest.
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
  const blocks = all.slice(0, limit).map(({ s, value }) => ({
    id: s.id,
    title: s.title,
    value,
    model: s.model,
    first: s.first,
    rest: false,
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

/**
 * The kept blocks plus the rest: the whole (`total`) less what the kept blocks sum to, never below
 * zero, and only when it is not a sliver.
 */
function withRest(kept: Array<MapItem>, total: number): Array<MapItem> {
  const rest = total - kept.reduce((n, b) => n + b.value, 0)
  if (rest <= 0 || rest <= REST_MIN_SHARE * total) {
    return kept
  }
  return [...kept, { id: REST_ID, title: "", value: rest, model: -1, first: 0, rest: true }]
}

/** A block's rectangle in px, with its gutter already inset. */
export type Box = MapItem & { left: number; top: number; width: number; height: number }

/** Space between neighbouring blocks, and the smallest block side worth drawing. */
const GUTTER = 4
const MIN_TILE = 28
/** Fewest blocks kept, whatever their size. */
const MIN_BLOCKS = 3

/**
 * Lays the blocks and the rest out in a field of `width` by `height` px. Blocks come largest first;
 * the smallest drop off the end until every block is readable, so heavy skew does not leave
 * slivers. The rest is worked out from the blocks kept at each step, so the usage of dropped
 * sessions folds into it: the drawn values sum to `total`, bar a sliver left out of the rest.
 */
export function fieldBoxes(source: MapSource, width: number, height: number): Array<Box> {
  const sorted = [...source.blocks].sort((a, b) => b.value - a.value)
  for (let n = sorted.length; ; n--) {
    const items = withRest(sorted.slice(0, n), source.total)
    const tiles = packRows(
      items.map((s) => ({ id: s.id, value: s.value })),
      width,
      height,
    )
    if (n <= MIN_BLOCKS || tiles.every((t) => Math.min(t.w, t.h) >= MIN_TILE)) {
      const byId = new Map(items.map((s) => [s.id, s]))
      return tiles.flatMap((t) => {
        const item = byId.get(t.id)
        if (!item) {
          return []
        }
        return [
          {
            ...item,
            left: t.x + GUTTER / 2,
            top: t.y + GUTTER / 2,
            width: t.w - GUTTER,
            height: t.h - GUTTER,
          },
        ]
      })
    }
  }
}
