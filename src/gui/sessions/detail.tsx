import { createUniqueId, Show } from "solid-js"
import { modelColor } from "../ui/model-color.ts"
import { fmtDayTime } from "../../model/dates.ts"
import { detailTabs, resolveTab } from "../../model/detail-tabs.ts"
import type { DetailTab } from "../../model/detail-tabs.ts"
import { duration } from "../../model/duration.ts"
import { rangeName } from "../copy/period.ts"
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
import { ByAgent } from "./by-agent.tsx"
import { DetailTabs } from "./tabs.tsx"
import { ToolCalls } from "./tool-calls.tsx"
import { titleOf } from "../../model/session-title.ts"
import { valueOf } from "../../model/unit.ts"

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
  narrow: boolean
}

/** The session on screen: the tabs, the hero, then By agent, Cost drivers, Timeline or Tool calls. */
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
  const tabs = () => detailTabs(props.d, days().length)
  const active = () => resolveTab(tabs(), props.tab)
  const idBase = createUniqueId()
  const activeDays = () => days().filter((d) => d.active).length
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
        <h3>{titleOf(props.summary.title)}</h3>
        <p class="tu-dim">
          <i style={{ background: color() }} />
          {model()?.id ?? "unknown model"} · {fmtDayTime(props.d.first)}
        </p>
      </div>

      <div class="tu-detail-cost">
        <strong>{usd(props.d.cost)}</strong>
        <span class="tu-dim">
          {compact(props.d.tokens)} tokens ·{" "}
          {days().length > 1 ? `${activeDays()} active days` : duration(props.d.minutes)}
        </span>
        <Show when={partial()}>
          <span class="tu-dim">
            {inRangeText()} of this · {rangeName(props.range)}
          </span>
        </Show>
      </div>

      <div
        class="tu-panel"
        data-tab={active()}
        role="tabpanel"
        id={`${idBase}-panel`}
        aria-labelledby={`${idBase}-tab-${active()}`}
      >
        <Show when={active() === "agents"}>
          <ByAgent d={props.d} metric={props.metric} colorOf={props.agentColor} />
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
          />
        </Show>
        <Show when={active() === "tools"}>
          <ToolCalls d={props.d} state={props.tools} narrow={props.narrow} />
        </Show>
      </div>
    </aside>
  )
}
