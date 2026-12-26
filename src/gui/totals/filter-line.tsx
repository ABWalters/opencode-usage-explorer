import { Show } from "solid-js"
import { format, percent } from "../../model/format.ts"
import type { Metric } from "../../model/unit.ts"
import { CLEAR_FOCUS, FILTER_HINT, SHOW_WHOLE } from "../copy/group.ts"
import type { Entry } from "../state/totals-model.ts"

/**
 * Under the hero: the selected day and the focused row as chips with their clear buttons, then
 * the shown figure against the period. With nothing selected it says how to narrow down, and it
 * keeps its height so the layout never jumps.
 */
export function FilterLine(props: {
  day?: string
  onClearDay: () => void
  focus?: { entry: Entry; round: boolean }
  onClearFocus: () => void
  part: number | null
  whole: number | null
  metric: Metric
  shareLabel?: string
  loading?: boolean
  scopePending?: boolean
  scopeUnavailable?: boolean
  /** Shown with nothing selected; defaults to the Model view's hint. */
  hint?: string
}) {
  return (
    <div class="tu-filter" data-loading={props.loading || undefined}>
      <Show
        when={props.day !== undefined || props.focus}
        fallback={<span class="tu-dim">{props.hint ?? FILTER_HINT}</span>}
      >
        <Show when={props.day}>
          {(d) => (
            <span class="tu-focus-chip">
              <i class="tu-day-swatch" />
              <span>{d()}</span>
              <button type="button" aria-label={SHOW_WHOLE} onClick={props.onClearDay}>
                ×
              </button>
            </span>
          )}
        </Show>
        <Show when={props.focus}>
          {(f) => (
            <span class="tu-focus-chip">
              <i
                class={f().round ? "tu-round" : undefined}
                style={{ background: f().entry.color }}
              />
              <span>{f().entry.name}</span>
              <button type="button" aria-label={CLEAR_FOCUS} onClick={props.onClearFocus}>
                ×
              </button>
            </span>
          )}
        </Show>
        <span class="tu-filter-share">
          <Show
            when={
              !props.scopePending &&
              !props.scopeUnavailable &&
              props.part !== null &&
              props.whole !== null
            }
            fallback={
              props.scopePending
                ? "Loading exact selected total…"
                : props.scopeUnavailable
                  ? "Exact selected total unavailable"
                  : "—"
            }
          >
            {format(props.part ?? 0, props.metric)} of {format(props.whole ?? 0, props.metric)} ·{" "}
            <b>{percent(props.part ?? 0, props.whole ?? 0)}%</b>{" "}
            {props.shareLabel ?? "of the period"}
          </Show>
        </span>
      </Show>
    </div>
  )
}
