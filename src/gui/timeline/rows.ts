import type { Lane } from "../../model/timeline.ts"

/** A lane on screen: its row, and how many nested lanes a fold hides under it. */
export type ShownLane = { lane: Lane; row: number; hidden: number; descendants: number }

/**
 * The lanes on screen. A folded lane hides everything nested under it, so the rows after it
 * skip those descendants.
 */
export function visibleRows(lanes: Lane[], isOpen: (l: Lane) => boolean) {
  const rows: ShownLane[] = []
  const rowOf = new Map<number, number>()
  let skip = Infinity
  lanes.forEach((lane, i) => {
    let descendants = 0
    while (lanes[i + 1 + descendants] && (lanes[i + 1 + descendants] as Lane).depth > lane.depth)
      descendants++
    if (lane.depth <= skip) skip = Infinity
    if (lane.depth > skip) return
    const folded = lane.depth > 0 && descendants > 0 && !isOpen(lane)
    rowOf.set(i, rows.length)
    rows.push({ lane, row: rows.length, hidden: folded ? descendants : 0, descendants })
    if (folded) skip = lane.depth
  })
  return { rows, rowOf }
}
