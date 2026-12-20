import { createUniqueId, Show } from "solid-js"
import { modelColor } from "../ui/model-color.ts"
import { dayName, fmtDayTime } from "../../model/dates.ts"
import { breakdownShown, dayFigures, dayItemised, wholeLineShown } from "../../model/breakdown.ts"
import { detailTabs, resolveTab } from "../../model/detail-tabs.ts"
import type { DetailTab } from "../../model/detail-tabs.ts"
import { duration } from "../../model/duration.ts"
import { rangeName } from "../copy/period.ts"
import { onDay, wholeSession } from "../copy/breakdown.ts"
import { compact, usd, valueText } from "../../model/format.ts"
import type { Range } from "../../model/range.ts"
import type { Metric } from "../../model/unit.ts"
import type {
  SessionDay,
  SessionDayRequest,
  SessionDetail,
  SessionSummary,
} from "../../wire/session.ts"
import type { SessionListItem } from "../../wire/sessions.ts"
import { DayView } from "../days/day-view.tsx"
import type { ToolCallsState } from "../state/use-tool-calls.ts"
import { Drivers } from "./drivers.tsx"
import { Facts } from "./facts.tsx"
import { Breakdown } from "./breakdown.tsx"
import { DetailTabs } from "./tabs.tsx"
import { ToolCalls } from "./tool-calls.tsx"
import { titleOf } from "../../model/session-title.ts"
import { valueOf } from "../../model/unit.ts"
import type { ApiPricingResult } from "../../wire/api-pricing.ts"
import type { ApiPricingRequest } from "../../wire/api-pricing.ts"
import type { Usage } from "../state/use-usage.ts"
import { ApiPricingCaption } from "../api-pricing-caption.tsx"

type SessionDetailProps = {
  /** The list entry the detail belongs to: its in-range usage. */
  top: SessionListItem
  /** The root session's summary from the server: detail, days and models. */
  summary: SessionSummary
  /** Loads one day's detail, for a session with more than one day. */
  loadDay: (req: SessionDayRequest) => Promise<SessionDay>
  range: Range
  metric: Metric
  /** The tab the user picked; one with no data falls back to the first that has some. */
  tab: DetailTab | null
  onTab: (tab: DetailTab) => void
  /** The per-call tool data for the Tool calls tab. */
  tools: ToolCallsState
  /** An agent's colour by name, as the totals draw it. */
  agentColor: (name: string) => string
  /** The selected day's start, ms, when the Session view has one. */
  day?: number
  narrow: boolean
  pricingEnabled: boolean
  pricing?: ApiPricingResult
  pricingStatus?: "loading" | "unavailable"
  apiPricing: Usage["apiPricing"]
  onBack: () => void
}

/** The session on screen: the tabs, the hero, then Breakdown, Cost drivers, Timeline or Tool calls. */
export function SessionDetailPanel(props: SessionDetailProps) {
  return (
    <Show when={props.summary.detail}>{(detail) => <DetailBody {...props} d={detail()} />}</Show>
  )
}

type BodyProps = SessionDetailProps & { d: SessionDetail }

function DetailBody(props: BodyProps) {
  const model = () => props.summary.models[props.d.model]
  const color = () => modelColor(props.d.model)
  const days = () => props.summary.days
  const tabs = () => detailTabs(props.d, days().length, breakdownShown(props.summary.slices))
  const active = () => resolveTab(tabs(), props.tab)
  const idBase = createUniqueId()
  const activeDays = () => days().filter((d) => d.active).length
  /** The selected day, or null for the whole session. */
  const day = () => props.day ?? null
  /** The header's figures: the selected day's when a day is picked, else the whole session's. */
  const shown = () => {
    const d = day()
    return d === null ? { cost: props.d.cost, tokens: props.d.tokens } : dayFigures(days(), d)
  }
  /** A picked day with usage that the slices left out (the bounds drop old days). */
  const notItemised = () => {
    const d = day()
    return d !== null && shown().tokens > 0 && !dayItemised(props.summary.slices.rows, d)
  }
  /** In-range usage differs from the whole session: say so once. */
  const partial = () => {
    const t = props.top
    const d = props.d
    const inRange = valueOf(t, props.metric)
    const whole = valueOf(d, props.metric)
    return Math.abs(inRange - whole) > Math.max(1e-9, whole * 1e-6)
  }
  const inRangeText = () => valueText(valueOf(props.top, props.metric), props.metric)
  return (
    <aside class="tu-detail" aria-label="Session detail">
      <DetailTabs tabs={tabs()} active={active()} idBase={idBase} onPick={props.onTab} />
      <div>
        <div class="tu-detail-heading">
          <button type="button" class="tu-detail-back" onClick={props.onBack}>
            Back
          </button>
          <h3 tabindex="-1">{titleOf(props.summary.title)}</h3>
        </div>
        <p class="tu-dim">
          <i style={{ background: color() }} />
          {model()?.id ?? "unknown model"} · {fmtDayTime(props.d.first)}
        </p>
      </div>

      <div class="tu-detail-cost">
        <strong>
          {props.pricingEnabled ? "Recorded cost " : ""}
          {usd(shown().cost)}
        </strong>
        <span class="tu-dim">
          {compact(shown().tokens)} tokens ·{" "}
          {props.day === undefined
            ? days().length > 1
              ? `${activeDays()} active days`
              : duration(props.d.minutes)
            : onDay(dayName(props.day))}
        </span>
        <Show when={day() === null && partial()}>
          <span class="tu-dim">
            {inRangeText()} of this · {rangeName(props.range)}
          </span>
        </Show>
        <Show when={wholeLineShown(day(), days().length)}>
          <span class="tu-dim tu-detail-whole">{wholeSession(usd(props.d.cost))}</span>
        </Show>
        <Show when={props.pricingEnabled && (day() === null || shown().tokens > 0)}>
          <ApiPricingCaption
            recordedCost={shown().cost}
            pricing={props.pricing}
            status={props.pricingStatus ?? (props.pricing ? undefined : "loading")}
            showRecorded={false}
          />
        </Show>
      </div>

      <div
        class="tu-panel"
        data-tab={active()}
        role="tabpanel"
        id={`${idBase}-panel`}
        aria-labelledby={`${idBase}-tab-${active()}`}
      >
        <Show when={active() === "breakdown"}>
          <Breakdown
            slices={props.summary.slices}
            models={props.summary.models}
            sessionId={props.summary.id}
            metric={props.metric}
            day={day()}
            notItemised={notItemised()}
            agentColor={props.agentColor}
          />
        </Show>
        <Show when={active() === "drivers"}>
          <Drivers d={props.d} />
          <Facts d={props.d} />
        </Show>
        <Show when={active() === "timeline"}>
          <DayView
            d={props.d}
            summary={props.summary}
            loadDay={props.loadDay}
            metric={props.metric}
            narrow={props.narrow}
            pricingEnabled={props.pricingEnabled}
            apiPricing={props.apiPricing}
          />
        </Show>
        <Show when={active() === "tools"}>
          <ToolCalls d={props.d} state={props.tools} narrow={props.narrow} />
        </Show>
      </div>
    </aside>
  )
}
