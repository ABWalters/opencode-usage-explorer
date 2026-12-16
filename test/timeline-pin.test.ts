import { expect, test } from "bun:test"
import { pinnedLane, visibleRows } from "../src/gui/timeline/rows.ts"
import type { Lane } from "../src/model/timeline.ts"

const lane = (unit: number, depth: number, parentLane: number): Lane =>
  ({ unit, depth, parentLane }) as Lane

// root > a > a1, root > b
const lanes = [lane(10, 0, -1), lane(11, 1, 0), lane(12, 2, 1), lane(13, 1, 0)]

test("a pinned lane folded away falls back to its nearest visible ancestor, not the root", () => {
  const open = visibleRows(lanes, () => true)
  expect(pinnedLane(lanes, open.rowOf, 12)?.unit).toBe(12)
  const folded = visibleRows(lanes, (l) => l.unit !== 11)
  expect(pinnedLane(lanes, folded.rowOf, 12)?.unit).toBe(11)
  expect(pinnedLane(lanes, folded.rowOf, 13)?.unit).toBe(13)
  expect(pinnedLane(lanes, folded.rowOf, null)?.unit).toBe(10)
})
