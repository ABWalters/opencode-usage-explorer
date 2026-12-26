import { Show } from "solid-js"
import { format } from "../../model/format.ts"
import { backToNow, isStepped } from "../../model/period.ts"
import type { Period } from "../../model/period.ts"
import type { Metric } from "../../model/unit.ts"
import type { ApiPricingResult } from "../../wire/api-pricing.ts"
import { BACK_TO_NOW } from "../copy/group.ts"
import { PixelDigits } from "../states/pixel-digits.tsx"
import { ApiPricingCaption } from "../api-pricing-caption.tsx"
import { PeriodPill } from "./period-pill.tsx"
import { UnitToggle } from "./unit-toggle.tsx"

/**
 * The hero: the total as pixels, then the caption. The period pill sits centred under the number;
 * the unit toggle and, once the period has stepped back, "Back to now" hang to its right, so they
 * never move the pill.
 */
export function Hero(props: {
  total: number
  metric: Metric
  period: Period
  now: number
  clock?: () => number
  onPeriod: (p: Period) => void
  onMetric: (m: Metric) => void
  pricingEnabled: boolean
  hasUsage: boolean
  recordedCost: number
  loading?: boolean
  loadingLabel?: string
  pricing?: ApiPricingResult
  pricingStatus?: "loading" | "unavailable"
}) {
  const text = () => (props.loading ? "—" : format(props.total, props.metric))
  return (
    <section
      class="tu-hero"
      aria-label={`Total ${props.metric === "cost" && props.pricingEnabled ? "recorded cost" : props.metric}`}
    >
      <PixelDigits
        value={text()}
        label={
          props.loading
            ? (props.loadingLabel ?? "Exact selected bucket total loading")
            : `${text()} ${props.metric === "cost" && props.pricingEnabled ? "recorded cost" : props.metric}`
        }
      />
      <div class="tu-caption tu-caption-unit">
        <span class="tu-caption-side" aria-hidden="true" />
        <PeriodPill
          period={props.period}
          now={props.now}
          clock={props.clock}
          onChange={props.onPeriod}
        />
        <span class="tu-caption-after">
          <UnitToggle
            metric={props.metric}
            onToggle={props.onMetric}
            recorded={props.pricingEnabled}
          />
          <Show when={isStepped(props.period)}>
            <button
              type="button"
              class="tu-link"
              onClick={() => props.onPeriod(backToNow(props.period))}
            >
              {BACK_TO_NOW}
            </button>
          </Show>
        </span>
      </div>
      <Show when={props.pricingEnabled && props.hasUsage}>
        <ApiPricingCaption
          recordedCost={props.recordedCost}
          pricing={props.pricing}
          status={props.pricingStatus ?? (props.pricing ? undefined : "loading")}
        />
      </Show>
    </section>
  )
}
