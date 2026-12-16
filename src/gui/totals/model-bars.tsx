import type { Metric } from "../../model/unit.ts"
import { rangeName } from "../copy/period.ts"
import type { TotalsModel } from "../state/totals-model.ts"
import { Plot } from "./plot.tsx"
import { Readout } from "./readout.tsx"

/** The bar chart by model over time: the hovered bar's readout, then the bars and their labels. */
export function ModelBars(props: {
  model: TotalsModel
  metric: Metric
  onHover: (i: number | null) => void
}) {
  const selected = () => props.model.selected()
  return (
    <section class="tu-chart" aria-label={`${props.model.unit()} by model over time`}>
      <div class="tu-section-head">
        <h2>
          {props.model.unit()} per {props.model.bar()} · {rangeName(props.model.rng())}
          {selected() ? ` · ${selected()?.id}` : ""}
        </h2>
      </div>

      <Readout
        active={props.model.active()}
        metric={props.metric}
        models={props.model.models()}
        shown={props.model.shown}
      />

      <Plot
        bars={props.model.bars()}
        max={props.model.max()}
        metric={props.metric}
        count={props.model.models().length}
        shown={props.model.shown}
        activeIndex={props.model.activeIndex()}
        labelStep={props.model.labelStep()}
        onHover={props.onHover}
      />
    </section>
  )
}
