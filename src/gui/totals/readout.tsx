import { For } from "solid-js"
import type { BucketTotals } from "../../model/buckets.ts"
import { modelColor } from "../ui/model-color.ts"
import { format } from "../../model/format.ts"
import type { Metric } from "../../model/unit.ts"
import type { ModelInfo } from "../../wire/shared.ts"

/** The hovered bar's title, total and the models that make it up. */
export function Readout(props: {
  active: BucketTotals | undefined
  metric: Metric
  models: Array<ModelInfo>
  shown: (i: number) => boolean
}) {
  const active = () => props.active
  const present = () =>
    props.models.map((_, i) => i).filter((i) => props.shown(i) && (active()?.perModel[i] ?? 0) > 0)
  return (
    <div class="tu-readout" aria-live="polite">
      <span class="tu-readout-title">{active()?.title}</span>
      <strong>{format(active()?.total ?? 0, props.metric)}</strong>
      <span class="tu-readout-models">
        <For each={present()}>
          {(i) => (
            <span>
              <i style={{ background: modelColor(i) }} />
              {props.models[i]?.id} {format(active()?.perModel[i] ?? 0, props.metric)}
            </span>
          )}
        </For>
      </span>
    </div>
  )
}
