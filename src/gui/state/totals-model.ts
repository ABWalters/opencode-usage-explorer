import { createMemo } from "solid-js"
import type { Accessor } from "solid-js"
import { bucketTotals, groupTotals } from "../../model/buckets.ts"
import type { GroupTotals } from "../../model/buckets.ts"
import { niceMax } from "../../model/format.ts"
import { agentOf, modelOf } from "../../model/group.ts"
import { rangeFor } from "../../model/range.ts"
import type { Range } from "../../model/range.ts"
import { rowsIn, rowValue } from "../../model/rows.ts"
import {
  both,
  focusKeep,
  inBar,
  periodStats,
  selectedBar,
  shareOf,
} from "../../model/model-view.ts"
import type { Slice } from "../../wire/totals.ts"
import type { LoadedTotals } from "./use-totals.ts"
import { unitToggle } from "../copy/unit.ts"
import type { Ui } from "./ui.ts"
import { valueOf } from "../../model/unit.ts"
import { agentColor, modelColor } from "../ui/model-color.ts"

/** One agent or model as the table, chart and donut name it. */
export type Entry = { name: string; sub?: string; color: string }

/** A table's total row: the sums of its rows in every figure the table shows. */
const ZERO: GroupTotals = { group: -1, tokens: 0, input: 0, output: 0, cache: 0, cost: 0 }
function sumTable(t: Array<GroupTotals>): GroupTotals {
  const s = { ...ZERO }
  for (const x of t) {
    s.tokens += x.tokens
    s.input += x.input
    s.output += x.output
    s.cache += x.cache
    s.cost += x.cost
  }
  return s
}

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
    return rangeFor(p.basis, p.span, now, p.offset)
  })
  const inRange = createMemo(() => rowsIn(rows(), rng()))
  const hasUsage = () => inRange().length > 0

  const agents = createMemo<Array<Entry>>(() =>
    data().agents.map((a, i) => ({
      name: a.name,
      sub: `${a.sessions} ${a.sessions === 1 ? "session" : "sessions"}`,
      color: agentColor(i),
    })),
  )
  const models = createMemo<Array<Entry>>(() =>
    data().models.map((m, i) => ({ name: m.id, sub: m.provider, color: modelColor(i) })),
  )

  const focus = () => ui.focus()
  /** The selected day as a bar index, or none. */
  const dayIndex = createMemo(() => selectedBar(rng().buckets, ui.day()))
  const onDay = () => inBar(rng().buckets, dayIndex())
  /** The By model table: the focus on an agent and the selected day narrow it. */
  const modelRows = createMemo(() => inRange().filter(both(focusKeep(focus(), "agent"), onDay())))
  /** The By agent table: the focus on a model and the selected day narrow it. */
  const agentRows = createMemo(() => inRange().filter(both(focusKeep(focus(), "model"), onDay())))
  /** The hero: both focuses and the selected day. */
  const heroRows = createMemo(() =>
    inRange().filter(both(focusKeep(focus(), "model"), both(focusKeep(focus(), "agent"), onDay()))),
  )
  const sumOf = (rs: Array<Slice>) => rs.reduce((n, r) => n + rowValue(r, metric()), 0)

  const periodTotal = createMemo(() => sumOf(inRange()))
  const heroTotal = createMemo(() => sumOf(heroRows()))

  /** The chart: one bar per bar of the range, stacked by model. An agent focus narrows it. */
  const bars = createMemo(() =>
    bucketTotals(rows(), rng(), metric(), models().length, modelOf, focusKeep(focus(), "agent")),
  )
  const max = createMemo(() => niceMax(Math.max(0, ...bars().map((b) => b.total))))
  const labelStep = () => Math.ceil(bars().length / (ui.narrow() ? 8 : 16))
  const stats = createMemo(() => periodStats(bars().map((b) => b.total)))

  const table = (rs: Array<Slice>, count: number, key: (r: Slice) => number) =>
    groupTotals(rs, count, key).sort((a, b) => valueOf(b, metric()) - valueOf(a, metric()))
  const modelTable = createMemo(() => table(modelRows(), models().length, modelOf))
  const agentTable = createMemo(() => table(agentRows(), agents().length, agentOf))
  const modelSum = createMemo(() => sumTable(modelTable()))
  const agentSum = createMemo(() => sumTable(agentTable()))
  /** A row's share of its own table, in the unit shown (the table's shares add to 100%). */
  const share = (t: GroupTotals, sum: GroupTotals) =>
    shareOf(valueOf(t, metric()), valueOf(sum, metric()))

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
    modelTable,
    agentTable,
    modelSum,
    agentSum,
    share,
    bar: () => rng().bar,
    unit: () => unitToggle(metric()).label,
  }
}

export type TotalsModel = ReturnType<typeof createTotalsModel>
