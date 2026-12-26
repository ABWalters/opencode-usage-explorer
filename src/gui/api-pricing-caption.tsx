import { Show } from "solid-js"
import type { ApiPricingResult } from "../wire/api-pricing.ts"
import { usd } from "../model/format.ts"

export function ApiPricingCaption(props: {
  recordedCost: number
  pricing?: ApiPricingResult
  status?: "loading" | "unavailable"
  showRecorded?: boolean
}) {
  const estimate = () => {
    if (props.status === "loading") {
      return "Loading…"
    }
    if (props.status === "unavailable") {
      return "Unavailable"
    }
    const pricing = props.pricing
    if (!pricing) {
      return "Unavailable"
    }
    if (pricing.priced === 0) {
      return pricing.unpriced + pricing.unknownRoute === 0 ? "Not applicable" : "Unavailable"
    }
    return pricing.cost > 0 && pricing.cost < 0.01 ? "< $0.01" : usd(pricing.cost)
  }

  return (
    <div class="tu-api-pricing" aria-label="Subscription API price estimate">
      <div class="tu-api-pricing-money">
        <Show when={props.showRecorded !== false}>
          <span>
            Recorded cost <strong>{usd(props.recordedCost)}</strong>
          </span>
        </Show>
        <span>
          <span aria-hidden="true">Est. </span>
          <span class="tu-api-pricing-sr">Estimated </span>
          API price <strong>{estimate()}</strong> (not a charge)
        </span>
      </div>
      <Show when={!props.status && props.pricing}>
        {(pricing) => (
          <>
            <div class="tu-api-pricing-counts">
              Verified ChatGPT subscription messages: {pricing().priced} priced,{" "}
              {pricing().unpriced} unpriced · Unknown route: {pricing().unknownRoute}{" "}
              {pricing().unknownRoute === 1 ? "message" : "messages"}
              <Show when={pricing().unknownRoute > 0}>
                {" "}
                Claude Agent messages count as unknown because persisted external login metadata
                does not establish whether use was a subscription.
              </Show>
              <Show when={pricing().stale ? pricing().fetchedAt : undefined}>
                {(fetchedAt) => (
                  <> · Stale rates fetched {new Date(fetchedAt()).toLocaleDateString()}</>
                )}
              </Show>
            </div>
          </>
        )}
      </Show>
    </div>
  )
}
