import { createMemo } from "solid-js"
import type { Accessor } from "solid-js"
import { bucketTotals } from "../../model/buckets.ts"

import { niceMax } from "../../model/format.ts"
import { modelIndexOf } from "../../model/group.ts"
import type { GroupTotals } from "../../model/buckets.ts"
import { rangeForPeriod } from "../../model/range.ts"
import type { Range } from "../../model/range.ts"
import { rowsIn } from "../../model/rows.ts"
import { breakdownTables, shareIn, totalOf } from "../../model/breakdown.ts"
import { both, focusKeep, inBar, periodStats, selectedBar } from "../../model/model-view.ts"
import type { LoadedTotals } from "./use-totals.ts"
import type { Slice } from "../../wire/totals.ts"
import { unitToggle } from "../copy/unit.ts"
import type { Ui } from "./ui.ts"
import { agentColor, modelColor } from "../ui/model-color.ts"
import { MODEL_OVERFLOW_KEY } from "../../model/model-key.ts"

/** One agent or model as the table, chart and donut name it. */
export type Entry = { name: string; sub?: string; color: string; key?: string; other?: boolean }

/**
 * Everything the Totals views draw, derived from one Totals load (which holds the period it was
 * asked for) and the unit, focus and selected day in `ui`. The Model view's rows are the loaded
 * slices narrowed by the focus and the selected day; nothing here reads more data. Group by
 * Session uses the bars, the period total and the range only.
 */
export function createTotalsModel(data: Accessor<LoadedTotals>, ui: Ui) {
  const rows = () => data().rows
  const metric = () => ui.metric()
  const rng = createMemo<Range>(() => {
    const { period: p, now } = data()
    return rangeForPeriod(p, now)
  })
  const inRange = createMemo(() => rowsForRange(rows(), rng()))
  const hasUsage = () => inRange().length > 0

  const agents = createMemo<Array<Entry>>(() =>
    data().agents.map((a, i) => ({
      name: a.other === true ? "Other agents" : a.name,
      sub: `${a.sessions} ${a.sessions === 1 ? "session" : "sessions"}`,
      color: agentColor(i),
    })),
  )
  const models = createMemo<Array<Entry>>(() =>
    data().models.map((m, i) => ({
      name: m.other === true ? "Other models" : m.id,
      sub: m.provider,
      color: modelColor(i),
      key: m.other === true ? MODEL_OVERFLOW_KEY : m.key,
      other: m.other === true,
    })),
  )

  const focus = () => ui.focus()
  /** The selected day as a bar index, or none. */
  const dayIndex = createMemo(() => selectedBar(rng().buckets, ui.day()))
  const onDay = () => inBar(rng().buckets, dayIndex())
  /** Both tables: each filtered by the other's focus and by the selected day. */
  const tables = createMemo(() =>
    breakdownTables(
      inRange(),
      { models: models().length, agents: agents().length },
      focus(),
      metric(),
      onDay(),
    ),
  )
  /** The hero: both focuses and the selected day. */
  const heroRows = createMemo(() =>
    inRange().filter(both(focusKeep(focus(), "model"), both(focusKeep(focus(), "agent"), onDay()))),
  )
  const periodTotal = createMemo(() => totalOf(inRange(), metric()))
  const heroTotal = createMemo(() => totalOf(heroRows(), metric()))
  const heroRecordedCost = createMemo(() => heroRows().reduce((sum, row) => sum + row.cost, 0))

  /** The chart: one bar per bar of the range, stacked by model. An agent focus narrows it. */
  const bars = createMemo(() =>
    bucketTotals(
      rows(),
      rng(),
      metric(),
      models().length,
      modelIndexOf,
      focusKeep(focus(), "agent"),
    ),
  )
  const max = createMemo(() => niceMax(Math.max(0, ...bars().map((b) => b.total))))
  const labelStep = () => Math.ceil(bars().length / (ui.narrow() ? 8 : 16))
  const stats = createMemo(() => periodStats(bars().map((b) => b.total)))

  const focusedAgent = () => {
    const f = focus()
    return f?.kind === "agent" ? agents()[f.index] : undefined
  }

  return {
    entries: models,
    agents,
    models,
    /** An agent's colour by name; an agent the totals do not list gets the lightest step. */
    agentColorOf: (name: string) => {
      const i = data().agents.findIndex((a) => a.name === name)
      return agentColor(i < 0 ? Number.MAX_SAFE_INTEGER : i)
    },
    focus,
    /** The focused model's index, which dims the other models' segments in the chart. */
    focusedModel: () => (focus()?.kind === "model" ? focus()?.index : undefined),
    focusedAgent,
    rng,
    hasUsage,
    heroTotal,
    heroRecordedCost,
    periodTotal,
    bars,
    max,
    labelStep,
    stats,
    dayIndex,
    /** The selected day's title ("Wed 16 Dec"), or undefined. */
    dayTitle: () => {
      const i = dayIndex()
      return i === undefined || i === null ? undefined : rng().buckets[i]?.title
    },
    modelTable: () => tables().modelTable,
    agentTable: () => tables().agentTable,
    modelSum: () => tables().modelSum,
    agentSum: () => tables().agentSum,
    share: (t: GroupTotals, sum: GroupTotals) => shareIn(metric())(t, sum),
    bar: () => rng().bar,
    unit: (recorded = false) => unitToggle(metric(), recorded).label,
  }
}

/** Keep server slices for intersecting bars, including a clipped first bar and no adjacent bars. */
export function rowsForRange<T extends Slice>(rows: Array<T>, range: Range): Array<T> {
  const first = range.buckets.find(
    (bucket) => bucket.start <= range.start && bucket.end > range.start,
  )
  const last = [...range.buckets].reverse().find((bucket) => bucket.start <= range.end)
  return first && last ? rowsIn(rows, { start: first.start, end: range.end }) : []
}

export type TotalsModel = ReturnType<typeof createTotalsModel>
