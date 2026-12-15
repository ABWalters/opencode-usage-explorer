import { type Accessor, createMemo } from "solid-js"
import { bucketTotals, type ModelTotals, modelTotals } from "../../model/buckets.ts"
import { niceMax } from "../../model/format.ts"
import { heatmap } from "../../model/heatmap.ts"
import { type Range, rangeFor } from "../../model/range.ts"
import { rowsIn, rowValue } from "../../model/rows.ts"
import type { Totals } from "../../types.ts"
import { heatWeeks, type Ui } from "./ui.ts"

/** Everything the Totals view draws, derived from one Totals load and the picks in `ui`. */
export function createTotalsModel(data: Accessor<Totals>, ui: Ui) {
  const rows = () => data().rows
  const count = () => data().models.length
  const rng = createMemo<Range>(() => {
    const p = ui.period()
    return rangeFor(p.basis, p.span, data().now, p.offset)
  })
  const inRange = createMemo(() => rowsIn(rows(), rng()))
  const hasUsage = () => inRange().length > 0
  const heroTotal = createMemo(() => {
    let n = 0
    for (const r of rowsIn(rows(), rng(), ui.model())) n += rowValue(r, ui.metric())
    return n
  })

  const bars = createMemo(() => bucketTotals(rows(), rng(), ui.metric(), count(), ui.model()))
  const max = createMemo(() => niceMax(Math.max(0, ...bars().map((b) => b.total))))
  const activeIndex = () => Math.min(ui.hover() ?? bars().length - 1, bars().length - 1)
  const active = () => bars()[activeIndex()]
  const labelStep = () => Math.ceil(bars().length / (ui.narrow() ? 8 : 16))
  const stats = createMemo(() => {
    const values = bars().map((b) => b.total)
    const active = values.filter((v) => v > 0).length
    return {
      peak: Math.max(0, ...values),
      active,
      average: values.reduce((n, v) => n + v, 0) / (active || 1),
    }
  })
  const heat = createMemo(() =>
    heatmap(rows(), heatWeeks(ui.narrow()), ui.metric(), rng(), data().now, ui.model()),
  )
  const shown = (i: number) => ui.model() === null || ui.model() === i
  const selected = () => {
    const i = ui.model()
    return i === null ? undefined : data().models[i]
  }

  // Models table: unfiltered for the range, focus dims the others.
  const table = createMemo(() =>
    modelTotals(inRange(), count()).sort(
      (a, b) => modelValue(b, ui.metric()) - modelValue(a, ui.metric()),
    ),
  )
  const sum = (pick: (t: ModelTotals) => number) => table().reduce((n, t) => n + pick(t), 0)
  const sums = createMemo(() => ({
    tokens: sum((t) => t.tokens),
    input: sum((t) => t.input),
    output: sum((t) => t.output),
    cache: sum((t) => t.cache),
    cost: sum((t) => t.cost),
  }))

  return {
    models: () => data().models,
    focus: ui.model,
    rng,
    hasUsage,
    heroTotal,
    selected,
    bars,
    max,
    activeIndex,
    active,
    labelStep,
    stats,
    heat,
    shown,
    table,
    sums,
    allValue: () => (ui.metric() === "cost" ? sums().cost : sums().tokens),
    bar: () => (ui.span() === "day" ? "hour" : "day"),
    unit: () => (ui.metric() === "cost" ? "Cost" : "Tokens"),
  }
}

export type TotalsModel = ReturnType<typeof createTotalsModel>

/** A model's value in the chosen metric: its cost, or its tokens. */
export const modelValue = (t: { cost: number; tokens: number }, metric: "tokens" | "cost") =>
  metric === "cost" ? t.cost : t.tokens
