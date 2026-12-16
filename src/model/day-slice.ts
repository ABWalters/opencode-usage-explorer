import type { Dataset } from "./dataset.ts"
import { sessionDetail } from "./session-detail.ts"
import type { SessionDetail } from "./session-detail.ts"

/**
 * The session tree restricted to [from, to): the messages that started in it, with each one's
 * end clipped to `to`, and the units that sent one or were dispatched in it (plus their
 * ancestors, so every lane keeps its parent). Units are renumbered; the root stays first.
 */
export function sliceDay(ds: Dataset, from: number, to: number): Dataset {
  const rows = ds.rows.filter((r) => r.t >= from && r.t < to)
  const keep = new Set<number>()
  const add = (u: number) => {
    for (let i = u; i >= 0 && !keep.has(i); i = ds.units[i]?.parent ?? -1) {
      keep.add(i)
    }
  }
  ds.units.forEach((u, i) => {
    if (u.depth === 0) {
      keep.add(i)
    } else if (u.created >= from && u.created < to) {
      add(i)
    }
  })
  for (const r of rows) {
    add(r.u)
  }
  const order = [...keep].sort((a, b) => a - b)
  const renumber = new Map(order.map((old, i) => [old, i]))
  return {
    ...ds,
    units: order.flatMap((old) => {
      const u = ds.units[old]
      return u ? [{ ...u, parent: renumber.get(u.parent) ?? -1 }] : []
    }),
    rows: rows.map((r) => ({ ...r, u: renumber.get(r.u) ?? 0, e: Math.min(r.e, to) })),
  }
}

/** What a day of the session looks like to the timeline; no detail when nothing ran. */
export function dayDetail(
  ds: Dataset,
  from: number,
  to: number,
): { ds: Dataset; detail: SessionDetail | null } {
  const part = sliceDay(ds, from, to)
  return { ds: part, detail: part.rows.length ? sessionDetail(part, 0) : null }
}
