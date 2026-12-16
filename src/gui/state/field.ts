import { createMemo, createSignal } from "solid-js"
import type { Accessor } from "solid-js"
import { packRows } from "../../model/pack.ts"
import type { Metric } from "../../model/unit.ts"
import type { SessionListItem } from "../../wire/sessions.ts"
import { observeWidth } from "./resize.ts"

/** Space between neighbouring blocks. */
const GUTTER = 4
/** Smallest block side worth drawing, and the fewest blocks kept regardless. */
const MIN_TILE = 28
const MIN_BLOCKS = 3
/** The grid is full width and short: its height follows the width within these bounds. */
const HEIGHT_RATIO = 0.46
const HEIGHT_MIN = 200
const HEIGHT_MAX = 360

/** One block on the field: the session and its rectangle in px, gutter already inset. */
export type Box = { s: SessionListItem; left: number; top: number; width: number; height: number }

/**
 * Lays the sessions out as blocks in a field that follows the measured width. Sessions too small to
 * draw as a readable block drop off the end, so heavy skew doesn't leave slivers.
 */
export function createField(items: Accessor<Array<SessionListItem>>, metric: Accessor<Metric>) {
  const [width, setWidth] = createSignal(480)
  const height = () =>
    Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, Math.round(width() * HEIGHT_RATIO)))

  const layout = createMemo(() => {
    const all = items()
    const m = metric()
    const byId = new Map(all.map((s) => [s.id, s]))
    for (let n = all.length; ; n--) {
      const tiles = packRows(
        all.slice(0, n).map((s) => ({ id: s.id, value: s[m] })),
        width(),
        height(),
      )
      if (n <= MIN_BLOCKS || tiles.every((t) => Math.min(t.w, t.h) >= MIN_TILE)) {
        const boxes: Array<Box> = tiles.flatMap((t) => {
          const s = byId.get(t.id)
          if (!s) {
            return []
          }
          return [
            {
              s,
              left: t.x + GUTTER / 2,
              top: t.y + GUTTER / 2,
              width: t.w - GUTTER,
              height: t.h - GUTTER,
            },
          ]
        })
        return { shown: n, boxes }
      }
    }
  })

  return {
    shown: () => layout().shown,
    boxes: () => layout().boxes,
    height,
    /** The field only exists once the first load has finished. */
    observe: (el: Element) => observeWidth(el, setWidth),
  }
}
