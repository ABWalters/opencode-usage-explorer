import type { Lane } from "../../model/timeline.ts"

/** A lane on screen: its row, and how many nested lanes sit under it. */
export type ShownLane = { lane: Lane; row: number; descendants: number }

/**
 * The lanes on screen. A folded lane hides everything nested under it, so the rows after it
 * skip those descendants.
 */
export function visibleRows(lanes: Array<Lane>, isOpen: (l: Lane) => boolean) {
  const rows: Array<ShownLane> = []
  const rowOf = new Map<number, number>()
  let skip = Infinity
  lanes.forEach((lane, i) => {
    let descendants = 0
    while (lanes[i + 1 + descendants] && (lanes[i + 1 + descendants] as Lane).depth > lane.depth) {
      descendants++
    }
    if (lane.depth <= skip) {
      skip = Infinity
    }
    if (lane.depth > skip) {
      return
    }
    const folded = lane.depth > 0 && descendants > 0 && !isOpen(lane)
    rowOf.set(i, rows.length)
    rows.push({ lane, row: rows.length, descendants })
    if (folded) {
      skip = lane.depth
    }
  })
  return { rows, rowOf }
}

/**
 * The lane the pinned card shows. When the pinned lane is folded away, the nearest ancestor
 * still on screen; the root when nothing was pinned.
 */
export function pinnedLane(lanes: Array<Lane>, rowOf: Map<number, number>, pinned: number | null) {
  let i = lanes.findIndex((l) => l.unit === pinned)
  while (i > 0 && !rowOf.has(i)) {
    i = (lanes[i] as Lane).parentLane
  }
  return lanes[Math.max(i, 0)]
}
