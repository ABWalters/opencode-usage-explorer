import { createSignal, For, Show } from "solid-js"
import type { BucketTotals } from "../../model/buckets.ts"
import { labelEvery } from "../../model/day-labels.ts"
import { format } from "../../model/format.ts"
import { dayAction } from "../../model/model-view.ts"
import type { Metric } from "../../model/unit.ts"
import { observeWidth } from "../state/resize.ts"
import { stripHour, stripHover, stripStats, stripTitle } from "../copy/session-map.ts"
import { TokenStack } from "../ui/token-stack.tsx"

/** The px between bars. Keep in step with `.tu-days-track` `gap` in session-map.css. */
const BAR_GAP = 6

/**
 * The Session view's day strip: one slim bar per day of the period, the selected day in the accent.
 * Hovering a bar lights its sessions in the map and names it in the head. An hour period has the
 * same bars, but no session split (the sessions read is per day), so its bars do not select.
 */
export function DayStrip(props: {
  bars: Array<BucketTotals>
  metric: Metric
  unit: string
  bar: "day" | "hour"
  /** The selected bar's index, or null. */
  day: number | null
  hover: number | null
  average: number
  /** The peak bar's index. */
  peak: number
  loading: boolean
  onHover: (i: number | null) => void
  onPick: (i: number) => void
}) {
  const max = () => Math.max(...props.bars.map((b) => b.total), 1)
  const [width, setWidth] = createSignal(0)
  /** Labels are shown every Nth bar, so they fit a narrow strip; every bar stays a button. */
  const every = () => labelEvery(props.bars.length, width(), BAR_GAP)
  const selectable = () => props.bar === "day"
  const hovered = () => (props.hover === null ? undefined : props.bars[props.hover])
  const head = () => {
    const h = hovered()
    if (h && props.hover !== null) {
      return selectable()
        ? stripHover(
            h.title,
            format(h.total, props.metric),
            dayAction(props.day, props.hover) === "whole" ? "clear" : "select",
          )
        : stripHour(h.title, format(h.total, props.metric))
    }
    const peak = props.bars[props.peak]
    return stripStats(
      format(props.average, props.metric),
      peak?.label ?? "",
      format(peak?.total ?? 0, props.metric),
    )
  }
  return (
    <section class="tu-days-wrap" aria-label={stripTitle(props.unit, props.bar)}>
      <div class="tu-section-head">
        <h2>{stripTitle(props.unit, props.bar)}</h2>
        <span class="tu-dim tu-days-head-note">{head()}</span>
      </div>
      <div class="tu-days-area" style={{ position: "relative" }}>
        <Show when={props.loading}>
          <TokenStack columns={props.bars.length} label="Loading days" />
        </Show>
        <div
          class="tu-days-track"
          ref={(el) => observeWidth(el, setWidth)}
          onMouseLeave={() => props.onHover(null)}
        >
          <For each={props.bars}>
            {(b, i) => (
              <button
                type="button"
                class="tu-days-day"
                data-static={!selectable() || undefined}
                aria-pressed={selectable() ? props.day === i() : undefined}
                aria-label={`${b.title}, ${format(b.total, props.metric)}`}
                data-picked={props.day === i() || undefined}
                data-off={(props.day !== null && props.day !== i()) || undefined}
                data-hover={props.hover === i() || undefined}
                onMouseEnter={() => props.onHover(i())}
                onFocus={() => props.onHover(i())}
                onClick={() => (selectable() ? props.onPick(i()) : undefined)}
              >
                <span class="tu-days-bar">
                  <i style={{ height: `${(b.total / max()) * 100}%` }} />
                </span>
                <span class="tu-days-x">{i() % every() === 0 ? b.label : ""}</span>
              </button>
            )}
          </For>
        </div>
      </div>
    </section>
  )
}
