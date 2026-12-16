import { format } from "../../model/format.ts"
import type { Metric } from "../../model/unit.ts"

/** The three numbers under the heatmap: peak, active count and the average of the active ones. */
export function Stats(props: {
  stats: { peak: number; active: number; average: number }
  metric: Metric
  bar: string
}) {
  return (
    <section class="tu-stats">
      <Stat value={format(props.stats.peak, props.metric)} label={`peak ${props.bar}`} />
      <Stat value={String(props.stats.active)} label={`active ${props.bar}s`} />
      <Stat value={format(props.stats.average, props.metric)} label={`avg / active ${props.bar}`} />
    </section>
  )
}

function Stat(props: { value: string; label: string }) {
  return (
    <div>
      <strong>{props.value}</strong>
      <span>{props.label}</span>
    </div>
  )
}
