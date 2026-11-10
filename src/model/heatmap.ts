import type { Metric, Slice } from "../types.ts"
import { MONTHS, startOfDay, weekday } from "./dates.ts"
import { rowValue } from "./rows.ts"

export type Cell = { day: number; level: 0 | 1 | 2 | 3 | 4; inRange: boolean } | null

/** Weeks of Monday-first columns, seven cells each; `null` for days after today. */
export function heatmap(
  rows: Slice[],
  weeks: number,
  metric: Metric,
  range: { start: number; end: number },
  now: number,
  model: number | null = null,
) {
  const byDay = new Map<number, number>()
  for (const r of rows) {
    if (model !== null && r.m !== model) continue
    const day = startOfDay(r.t)
    byDay.set(day, (byDay.get(day) ?? 0) + rowValue(r, metric))
  }
  const active = [...byDay.values()].filter((v) => v > 0).sort((a, b) => a - b)
  const q = (p: number) => active[Math.floor(active.length * p)] ?? 0
  const cuts = [q(0.25), q(0.5), q(0.75), q(0.92)]
  // Four cuts give five buckets, but levels stop at 4: the busiest days share the top style.
  const level = (v: number) =>
    (v <= 0 ? 0 : Math.min(4, 1 + cuts.filter((c) => v > c).length)) as 0 | 1 | 2 | 3 | 4
  const today = startOfDay(now)
  const lastMonday = startOfDay(today, -weekday(today))
  const columns: Cell[][] = []
  for (let w = weeks - 1; w >= 0; w--) {
    const monday = startOfDay(lastMonday, -w * 7)
    columns.push(
      Array.from({ length: 7 }, (_, d) => {
        const day = startOfDay(monday, d)
        if (day > today) return null
        return {
          day,
          level: level(byDay.get(day) ?? 0),
          inRange: day + 86_400_000 > range.start && day <= range.end,
        }
      }),
    )
  }
  const labels = columns.flatMap((col, c) => {
    const first = col.find(
      (cell) => cell && new Date(cell.day).getDate() <= 7 && new Date(cell.day).getDay() === 1,
    )
    return first ? [{ column: c, text: MONTHS[new Date(first.day).getMonth()] as string }] : []
  })
  return { columns, labels }
}
