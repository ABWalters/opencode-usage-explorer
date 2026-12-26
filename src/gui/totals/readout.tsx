import { Show } from "solid-js"
import { format } from "../../model/format.ts"
import type { Metric } from "../../model/unit.ts"

/**
 * The line above the chart: the period (or the focused row over it) and its total, then the
 * average bar and the peak bar. It describes the period, not the hovered bar. Replaces the figures
 * while the next period loads.
 */
export function Readout(props: {
  /** The period's name, prefixed by a focused agent when the chart is filtered by it. */
  title: string
  total: number
  average: number
  peak?: { title: string; total: number }
  metric: Metric
  /** "a day" or "an hour". */
  perBar: string
  loadingText?: string
  omitStats?: boolean
}) {
  return (
    <div class="tu-readout" aria-live="polite">
      <Show
        when={!props.loadingText}
        fallback={<span class="tu-readout-title">{props.loadingText}</span>}
      >
        <span class="tu-readout-title">{props.title}</span>
        <b class="tu-readout-total">{format(props.total, props.metric)}</b>
        <Show when={!props.omitStats}>
          <span class="tu-dim">
            avg {format(props.average, props.metric)} {props.perBar}
            <Show when={props.peak}>
              {(p) => (
                <>
                  {" "}
                  · peak {p().title} {format(p().total, props.metric)}
                </>
              )}
            </Show>
          </span>
        </Show>
      </Show>
    </div>
  )
}

/** DS1 summary above the recorded-only Cost chart. */
export function DailyCostReadout(props: {
  title: string
  total: number
  average: number
  peak?: { title: string; total: number }
  perBar: string
  loadingText?: string
}) {
  return (
    <div
      class="tu-cost-summary"
      aria-label={`${props.title} · recorded cost chart summary`}
      aria-live="polite"
    >
      <Show
        when={!props.loadingText}
        fallback={<span class="tu-cost-summary-loading">{props.loadingText}</span>}
      >
        <div class="tu-cost-summary-item">
          <strong>{format(props.total, "cost")}</strong>
          <span>Recorded total</span>
        </div>
        <div class="tu-cost-summary-item">
          <strong>{format(props.average, "cost")}</strong>
          <span>{props.perBar === "an hour" ? "Hourly average" : "Daily average"}</span>
        </div>
        <div class="tu-cost-summary-item">
          <strong>{props.peak ? format(props.peak.total, "cost") : "—"}</strong>
          <span>Peak · {props.peak?.title ?? "—"}</span>
        </div>
      </Show>
    </div>
  )
}
