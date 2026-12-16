import { Show } from "solid-js"
import type { JSX } from "solid-js"
import { stamp } from "../../model/dates.ts"
import { elapsed } from "../../model/duration.ts"
import { percent, valueText } from "../../model/format.ts"
import type { Lane } from "../../model/timeline.ts"
import type { Metric } from "../../model/unit.ts"
import type { ModelInfo } from "../../wire/shared.ts"
import { NO_ACTIVITY_IN_RANGE } from "../copy/activity.ts"
import { laneColor, laneInitial, laneName, unitOf } from "./labels.ts"

/** The hovered (or pinned) lane's details, under the timeline. */
export function Card(props: { lane: Lane | undefined; models: Array<ModelInfo>; metric: Metric }) {
  const fmt = (n: number) => valueText(n, props.metric)
  const unit = () => unitOf(props.metric)
  const model = (l: Lane) => props.models[l.model]

  return (
    <Show when={props.lane}>
      {(l) => (
        <div class="tu-tl-card" aria-live="polite">
          <span
            class="tu-chip"
            style={{ "--c": laneColor(l()) } as JSX.CSSProperties}
            aria-hidden="true"
          >
            {laneInitial(l())}
          </span>
          <div>
            <p>
              <b>{laneName(l())}</b>
              <Show when={l().depth === 0 && l().agent}>
                <span class="tu-dim"> (own) · {l().agent}</span>
              </Show>
              <Show when={l().depth > 0 && l().title}>
                <span class="tu-dim"> · {l().title}</span>
              </Show>
            </p>
            <p class="tu-dim">
              <Show when={model(l())} fallback="no model">
                {(m) => m().id}
              </Show>
              {" · "}
              <b>{fmt(l().value)}</b> {unit()}
              {" · "}
              {percent(l().share, 1)}% of session
              {" · "}
              {l().ran
                ? `ran ${elapsed((l().last as number) - (l().first as number))}`
                : NO_ACTIVITY_IN_RANGE}
              <Show when={l().ran && l().depth > 0}>{` · ${stamp(l().first as number)}`}</Show>
            </p>
          </div>
        </div>
      )}
    </Show>
  )
}
