import { Show } from "solid-js"
import { dayName } from "../../model/dates.ts"
import { dayValue } from "../../model/days.ts"
import { compact, duration, usd } from "../../model/format.ts"
import type {
  Day,
  Metric,
  SessionDay,
  SessionDayRequest,
  SessionDetail,
  SessionSummary,
} from "../../types.ts"
import { LoadFailed } from "../states/notices.tsx"
import { heatWeeks, RippleGrid } from "../states/skeleton.tsx"
import { SubagentTimeline } from "../timeline/timeline.tsx"
import { EmptyDay } from "./empty-day.tsx"
import { Ribbon } from "./ribbon.tsx"
import { createDayPicker } from "./use-day.ts"
import { createDayDetail } from "./use-day-detail.ts"

type Props = {
  /** The whole session's detail: the figures under the ribbon and the single-day timeline. */
  d: SessionDetail
  summary: SessionSummary
  loadDay: (req: SessionDayRequest) => Promise<SessionDay>
  metric: Metric
  narrow: boolean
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
        <Show when={day()}>{(d) => <ReadOut day={d()} d={props.d} metric={props.metric} />}</Show>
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
    <Show
      when={props.part.ready()}
      fallback={
        <Show
          when={props.part.error()}
          fallback={
            <Show when={props.part.skeleton()}>
              <RippleGrid cols={heatWeeks(props.narrow)} rows={4} label="Loading day" />
            </Show>
          }
        >
          {(message) => (
            <LoadFailed
              label="Couldn't load the day"
              message={message()}
              retry={props.part.retry}
            />
          )}
        </Show>
      }
    >
      {(loaded) => (
        <Show when={loaded().detail}>
          {(detail) => (
            <SubagentTimeline d={detail()} models={loaded().models} metric={props.metric} />
          )}
        </Show>
      )}
    </Show>
  )
}

/** The selected day's figures, under the ribbon; its date is in the heading. */
function ReadOut(props: { day: Day; d: SessionDetail; metric: Metric }) {
  const share = () => {
    const whole = props.metric === "cost" ? props.d.cost : props.d.tokens
    return whole > 0 ? Math.round((dayValue(props.day, props.metric) / whole) * 100) : 0
  }
  return (
    <p class="tu-day-read">
      <Show when={props.day.active} fallback={<span class="tu-dim">No activity</span>}>
        <b>{usd(props.day.cost)}</b>
        <span class="tu-dim">
          {" "}
          · {compact(props.day.tokens)} tokens ·{" "}
          {duration(Math.round((props.day.last - props.day.first) / 60_000))} · {share()}% of
          session
        </span>
      </Show>
    </p>
  )
}
