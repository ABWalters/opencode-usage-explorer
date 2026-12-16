import type { Metric } from "../../model/unit.ts"
import type { TotalsModel } from "../state/totals-model.ts"
import { Heatmap } from "./heatmap.tsx"
import { ModelBars } from "./model-bars.tsx"
import { ModelsTable } from "./models-table.tsx"
import { Stats } from "./stats.tsx"

/** The Totals body under the hero: heatmap, stats, the bar chart and the models table. */
export function TotalsSections(props: {
  model: TotalsModel
  metric: Metric
  onHover: (i: number | null) => void
  onFocus: (i: number | null) => void
}) {
  return (
    <>
      <Heatmap heat={props.model.heat()} />
      <Stats stats={props.model.stats()} metric={props.metric} bar={props.model.bar()} />
      <ModelBars model={props.model} metric={props.metric} onHover={props.onHover} />
      <ModelsTable model={props.model} metric={props.metric} onFocus={props.onFocus} />
    </>
  )
}
