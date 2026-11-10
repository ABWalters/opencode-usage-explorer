import { Show } from "solid-js"
import { format } from "../../model/format.ts"
import type { Period } from "../../model/period.ts"
import type { Metric, ModelInfo } from "../../types.ts"
import { Indexing } from "../states/notices.tsx"
import { PixelDigits } from "../states/pixel-digits.tsx"
import { PeriodPill } from "./period-pill.tsx"
import { UnitToggle } from "./unit-toggle.tsx"

/**
 * The hero: the total as pixels, then the caption. The period pill sits centred under the number;
 * the unit toggle and the focused model hang to its right, so they never move the pill. The
 * indexing notice hangs under the caption.
 */
export function Hero(props: {
  total: number
  metric: Metric
  period: Period
  now: number
  selected?: ModelInfo
  /** The shown totals are partial: the notice sits in the caption row. */
  indexing?: boolean
  onPeriod: (p: Period) => void
  onMetric: (m: Metric) => void
}) {
  const text = () => format(props.total, props.metric)
  return (
    <section class="tu-hero" aria-label={`Total ${props.metric}`}>
      <PixelDigits value={text()} label={`${text()} ${props.metric}`} />
      <div class="tu-caption tu-caption-unit">
        <span class="tu-caption-side" aria-hidden="true" />
        <PeriodPill period={props.period} now={props.now} onChange={props.onPeriod} />
        <span class="tu-caption-after">
          <UnitToggle metric={props.metric} onToggle={props.onMetric} />
          <Show when={props.selected}>{(m) => <span>· {m().id}</span>}</Show>
        </span>
        <Show when={props.indexing}>
          <Indexing />
        </Show>
      </div>
    </section>
  )
}
