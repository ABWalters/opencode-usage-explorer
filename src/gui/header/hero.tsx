import { Show } from "solid-js"
import { format, usd } from "../../model/format.ts"
import { backToNow, isStepped } from "../../model/period.ts"
import type { Period } from "../../model/period.ts"
import type { Metric } from "../../model/unit.ts"
import type { ApiPricingResult } from "../../wire/api-pricing.ts"
import { BACK_TO_NOW } from "../copy/group.ts"
import { PixelDigits } from "../states/pixel-digits.tsx"
import { ApiPricingCaption } from "../api-pricing-caption.tsx"
import { PeriodPill } from "./period-pill.tsx"
import { UnitToggle } from "./unit-toggle.tsx"
import { CostInfo } from "../ui/cost-info.tsx"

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
  pricingStatus?: "loading" | "unavailable" | "not-applicable"
  /** Model view's estimate affects the hero; Session retains its independent scalar caption. */
  forModel?: boolean
  costValue?: number | null
}) {
  const costText = () =>
    props.costValue === null
      ? "—"
      : `${usd(props.costValue ?? props.recordedCost)}${(props.pricing?.priced ?? 0) > 0 ? "*" : ""}`
  const text = () =>
    props.loading
      ? "—"
      : props.forModel && props.metric === "cost"
        ? costText()
        : format(props.total, props.metric)
  const partial = () => (props.pricing?.unpriced ?? 0) + (props.pricing?.unknownRoute ?? 0) > 0
  const costInfo = () => (
    <CostInfo
      scope="hero"
      enabled={props.pricingEnabled}
      recorded={props.recordedCost}
      pricing={props.pricing}
      status={props.pricingStatus}
    />
  )
  return (
    <section class="tu-hero" aria-label={`Total ${props.metric}`}>
      <PixelDigits
        value={text()}
        label={
          props.loading
            ? (props.loadingLabel ?? "Exact selected bucket total loading")
            : `${text()} ${
                props.metric === "cost" && props.pricingEnabled && !props.forModel
                  ? "recorded cost"
                  : props.metric
              }${
                props.forModel && props.metric === "cost" && (props.pricing?.priced ?? 0) > 0
                  ? ", includes estimated API rates, not a charge"
                  : ""
              }`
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
            recorded={props.pricingEnabled && !props.forModel}
          />
          <Show when={props.forModel && props.pricingEnabled && props.metric === "cost"}>
            {costInfo()}
          </Show>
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
      <Show
        when={props.forModel && props.pricingEnabled && props.hasUsage && props.metric !== "cost"}
      >
        <div class="tu-model-cost-line">
          <span>Cost</span>
          <strong>{costText()}</strong>
          <Show when={partial() && (props.pricing?.priced ?? 0) > 0}>
            <span>Partial</span>
          </Show>
          {costInfo()}
        </div>
      </Show>
      <Show
        when={
          props.forModel &&
          props.pricingEnabled &&
          props.hasUsage &&
          props.metric === "cost" &&
          (props.pricing?.priced ?? 0) > 0 &&
          partial()
        }
      >
        <span class="tu-model-cost-partial">Partial · * includes API estimate</span>
      </Show>
      <Show when={!props.forModel && props.pricingEnabled && props.hasUsage}>
        <ApiPricingCaption
          recordedCost={props.recordedCost}
          pricing={props.pricing}
          status={
            props.pricingStatus === "not-applicable"
              ? undefined
              : (props.pricingStatus ?? (props.pricing ? undefined : "loading"))
          }
        />
      </Show>
    </section>
  )
}
