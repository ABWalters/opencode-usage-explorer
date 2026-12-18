import { For, Show } from "solid-js"
import { format, percent } from "../../model/format.ts"
import type { BucketTotals } from "../../model/buckets.ts"
import type { Metric } from "../../model/unit.ts"
import { DAY_ACTION } from "../copy/group.ts"
import type { DayAction } from "../../model/model-view.ts"
import type { Entry } from "../state/totals-model.ts"
import type { TipPlacement } from "../../model/tip-place.ts"

/**
 * The hover card beside a bar: the bar's models with their values and shares, then what a click
 * on the bar does. `placement` (from `placeTip`) picks the side and the nudge that keeps it in the plot.
 */
export function DayTip(props: {
  bar: BucketTotals
  entries: Array<Entry>
  metric: Metric
  placement: TipPlacement
  action: DayAction
}) {
  const rows = () =>
    props.entries
      .map((e, i) => ({ e, v: props.bar.parts[i] ?? 0 }))
      .filter((r) => r.v > 0)
      .sort((a, b) => b.v - a.v)
  return (
    <div
      class="tu-day-tip"
      data-flip={props.placement.flip || undefined}
      style={{ translate: `${props.placement.shift}px 0` }}
      role="tooltip"
    >
      <div class="tu-day-tip-head">
        <b>{props.bar.title}</b>
        <b>{format(props.bar.total, props.metric)}</b>
      </div>
      <For each={rows()}>
        {(r) => (
          <div class="tu-day-tip-row">
            <i style={{ background: r.e.color }} />
            <span>{r.e.name}</span>
            <span class="tu-num">{format(r.v, props.metric)}</span>
            <span class="tu-num tu-dim">{percent(r.v, props.bar.total)}%</span>
          </div>
        )}
      </For>
      <Show when={rows().length === 0}>
        <span class="tu-dim">No usage in this bar</span>
      </Show>
      <div class="tu-day-tip-foot">{DAY_ACTION[props.action]}</div>
    </div>
  )
}
