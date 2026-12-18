import type { JSX } from "solid-js"
import { Plot } from "./plot.tsx"
import type { PlotProps } from "./plot.tsx"

/**
 * The day (or hour) chart under the hero: a title, the readout slot, then the stacked bars. The
 * figures dim and the token stack plays while the next period loads. The optional `selected`,
 * `onPick` and `tip` props belong to the Model view's day selection and hover card.
 */
export function Chart(props: PlotProps & { title: string; readout: JSX.Element }) {
  return (
    <section class="tu-chart" aria-label={props.title} data-loading={props.loading || undefined}>
      <div class="tu-section-head">
        <h2>{props.title}</h2>
      </div>
      {props.readout}
      <Plot {...props} />
    </section>
  )
}
