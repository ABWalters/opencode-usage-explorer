import { Show } from "solid-js"
import type { Accessor } from "solid-js"
import { dayName } from "../../model/dates.ts"
import { duration } from "../../model/duration.ts"
import { compact, percent, usd } from "../../model/format.ts"
import type {
  Day,
  SessionDay,
  SessionDayRequest,
  SessionDetail,
  SessionSummary,
} from "../../wire/session.ts"
import type { Metric } from "../../model/unit.ts"
import { NO_ACTIVITY } from "../copy/activity.ts"
import { rippleCols } from "../state/ui.ts"
import { Async } from "../ui/async.tsx"
import { SubagentTimeline } from "../timeline/timeline.tsx"
import { EmptyDay } from "./empty-day.tsx"
import { Ribbon } from "./ribbon.tsx"
import { createDayPicker } from "./use-day.ts"
import { createDayDetail } from "./use-day-detail.ts"
import { MINUTE } from "../../shared/time.ts"
import { valueOf } from "../../model/unit.ts"
import { ApiPricingCaption } from "../api-pricing-caption.tsx"
import type { ApiPricingResult } from "../../wire/api-pricing.ts"
import type { ApiPricingRequest } from "../../wire/api-pricing.ts"
import type { useApiPricing } from "../state/use-api-pricing.ts"

type Props = {
  /** The whole session's detail: the figures under the ribbon and the single-day timeline. */
  d: SessionDetail
  summary: SessionSummary
  loadDay: (req: SessionDayRequest) => Promise<SessionDay>
  metric: Metric
  narrow: boolean
  pricingEnabled: boolean
  apiPricing: (request: Accessor<ApiPricingRequest | undefined>) => ReturnType<typeof useApiPricing>
}

/**
 * The sub-agent view paged by day: a ribbon of the session's days, the selected day's figures,
 * then that day's timeline, or an empty state when nothing ran. A session that fits one day
 * has no ribbon and shows its whole timeline.
 */
export function DayView(props: Props) {
  const days = () => props.summary.days
  const pick = createDayPicker(days, () => props.summary.id)
  const day = () => pick.current()
  const part = createDayDetail({
    id: () => props.summary.id,
    models: () => props.summary.models,
    day,
    load: props.loadDay,
  })
  const pricingRequest = () => {
    const selected = day()
    return props.pricingEnabled && selected?.active
      ? {
          scope: "session" as const,
          rootId: props.summary.id,
          window: { from: selected.start, to: selected.end },
        }
      : undefined
  }
  const pricing = props.apiPricing(pricingRequest)
  const pricingStatus = () =>
    pricing.status() ?? (pricing.result()?.unavailable ? ("unavailable" as const) : undefined)
  return (
    <Show
      when={days().length > 1}
      fallback={
        <SubagentTimeline d={props.d} models={props.summary.models} metric={props.metric} />
      }
    >
      <section class="tu-days" aria-label="Daily">
        <h4>
          Daily
          <Show when={day()}>{(d) => <span class="tu-dim"> · {dayName(d().start)}</span>}</Show>
        </h4>
        <Ribbon days={days()} pick={pick} metric={props.metric} />
        <Show when={day()}>
          {(d) => (
            <ReadOut
              day={d()}
              d={props.d}
              metric={props.metric}
              pricingEnabled={props.pricingEnabled}
              pricing={pricing.result()}
              pricingStatus={pricingStatus()}
            />
          )}
        </Show>
      </section>
      <Show when={day()}>
        {(d) => (
          <Show
            when={d().active}
            fallback={
              <EmptyDay
                day={d().start}
                before={pick.near(-1)}
                after={pick.near(1)}
                onGo={pick.go}
              />
            }
          >
            <ActiveDay part={part} narrow={props.narrow} metric={props.metric} />
          </Show>
        )}
      </Show>
    </Show>
  )
}

/** A day with messages: its timeline once loaded, a skeleton or a retry notice until then. */
function ActiveDay(props: {
  part: ReturnType<typeof createDayDetail>
  narrow: boolean
  metric: Metric
}) {
  return (
    <Async
      ready={!!props.part.ready()}
      error={props.part.error()}
      skeleton={props.part.skeleton()}
      cols={rippleCols(props.narrow)}
      rows={4}
      loading="Loading day"
      failed="Couldn't load the day"
      retry={props.part.retry}
    >
      <Show when={props.part.ready()}>
        {(loaded) => (
          <Show when={loaded().detail}>
            {(detail) => (
              <SubagentTimeline d={detail()} models={loaded().models} metric={props.metric} />
            )}
          </Show>
        )}
      </Show>
    </Async>
  )
}

/** The selected day's figures, under the ribbon; its date is in the heading. */
function ReadOut(props: {
  day: Day
  d: SessionDetail
  metric: Metric
  pricingEnabled: boolean
  pricing?: ApiPricingResult
  pricingStatus?: "loading" | "unavailable"
}) {
  const share = () => {
    return percent(valueOf(props.day, props.metric), valueOf(props.d, props.metric))
  }
  return (
    <div class="tu-day-read">
      <Show when={props.day.active} fallback={<span class="tu-dim">{NO_ACTIVITY}</span>}>
        <b>
          {props.pricingEnabled ? "Recorded cost " : ""}
          {usd(props.day.cost)}
        </b>
        <span class="tu-dim">
          {" "}
          · {compact(props.day.tokens)} tokens ·{" "}
          {duration(Math.round((props.day.last - props.day.first) / MINUTE))} · {share()}% of
          session
        </span>
      </Show>
      <Show when={props.pricingEnabled && props.day.active}>
        <ApiPricingCaption
          recordedCost={props.day.cost}
          pricing={props.pricing}
          status={props.pricingStatus}
          showRecorded={false}
        />
      </Show>
    </div>
  )
}
