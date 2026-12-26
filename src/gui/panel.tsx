import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import type { Accessor } from "solid-js"
import { createGate, RELOAD } from "./state/load.ts"
import { periodDates, samePeriod } from "../model/period.ts"
import { Header } from "./header/header.tsx"
import { Hero } from "./header/hero.tsx"
import { Sessions } from "./sessions/sessions.tsx"
import { createTotalsModel } from "./state/totals-model.ts"
import type { TotalsModel } from "./state/totals-model.ts"
import { useUsage } from "./state/use-usage.ts"
import type { Usage, UsageOptions } from "./state/use-usage.ts"
import type { LoadedTotals } from "./state/use-totals.ts"
import type { ApiPricingRequest } from "../wire/api-pricing.ts"
import { OTHER_KEY } from "../model/model-key.ts"
import { dayAction, pickDay, pickFocus } from "../model/model-view.ts"
import { placeTip } from "../model/tip-place.ts"
import { chartTitle, countingText, perBar } from "./copy/group.ts"
import { periodLabel, rangeName } from "./copy/period.ts"
import { EmptyRange, LoadError, OfflineNotice } from "./states/notices.tsx"
import { TotalsSkeleton } from "./states/skeleton.tsx"
import { FailedNotice } from "./ui/failed.tsx"
import { Chart } from "./totals/chart.tsx"
import { DayTip } from "./totals/day-tip.tsx"
import { FilterLine } from "./totals/filter-line.tsx"
import { ModelTables } from "./totals/model-tables.tsx"
import { Readout } from "./totals/readout.tsx"
import { sessionPricingScopeMatches } from "./state/session-pricing-scope.ts"
import { formatRecordedUsd } from "../standalone/usd.ts"
import { selectStandaloneScope } from "./state/standalone-scope.ts"
import type { StandaloneTotalsResponse } from "../standalone/contract.ts"

type UsageViewProps = UsageOptions & {
  /** CSS font family for the view. Falls back to the system monospace. */
  font?: string
}

/** A self-contained token usage view. Takes no host context, so it also mounts in a plain browser page. */
export function UsageView(props: UsageViewProps) {
  const usage = useUsage(props)
  const { ui, totals } = usage
  return (
    <div
      class="tu-wrap"
      ref={ui.observe}
      style={props.font?.trim() ? { "--tu-font": `${props.font}, var(--tu-mono)` } : undefined}
    >
      <div class="tu" data-narrow={ui.narrow() || undefined}>
        <Header usage={usage} controls={!usage.offline()} standalone={props.standalone} />
        <Show
          when={usage.offline()}
          fallback={
            <Show when={totals.ready()} fallback={<Loading usage={usage} />}>
              {(data) => <Body data={data} usage={usage} />}
            </Show>
          }
        >
          {(machine) => <OfflineNotice machine={machine()} retry={usage.retry} />}
        </Show>
      </div>
    </div>
  )
}

/** Before the first Totals load: the skeleton, or the failure with a refresh. */
function Loading(props: { usage: Usage }) {
  const { ui, totals } = props.usage
  return (
    <Show when={totals.error() || totals.skeleton()}>
      <Show
        when={totals.error()}
        fallback={
          <TotalsSkeleton metric={ui.metric()} period={ui.period()} now={props.usage.now()} />
        }
      >
        {(message) => <LoadError message={message()} retry={props.usage.retry} />}
      </Show>
    </Show>
  )
}

/** Whether a scope has any tokens or recorded cost. */
const exactScopeHasUsage = (scope: { tokens: number; recordedUsd: number } | undefined) =>
  (scope?.tokens ?? 0) > 0 || (scope?.recordedUsd ?? 0) > 0

/**
 * The loaded view: hero, filter line, then the grouping's figures. The hero and the filter line
 * follow the selected day in both groupings; only Model has a focused row to name.
 */
function Body(props: { data: Accessor<LoadedTotals>; usage: Usage }) {
  const { ui, totals } = props.usage
  const model = createTotalsModel(props.data, ui)
  const exactPeriod = () => props.data().standalone !== undefined && ui.day() === null
  const exactScope = createMemo(() => selectStandaloneScope(props.data(), ui.focus()))
  const [omittedDayState, setOmittedDayState] = createSignal<{
    start: number
    result?: StandaloneTotalsResponse
    error?: true
  }>()
  let omittedDayRequest = 0
  const omittedDay = () => {
    const data = props.data().standalone
    const start = ui.day()
    if (!data?.omitted || start === null) {
      return false
    }
    const firstRetained = data.chart.rows[0]?.t
    return firstRetained === undefined || start < firstRetained
  }
  createEffect(() => {
    const start = ui.day()
    const data = props.data().standalone
    if (start === null || !omittedDay() || !data) {
      setOmittedDayState(undefined)
      return
    }
    const range = model.rng()
    const bucket = range.buckets.find((item) => item.start === start)
    const load = props.usage.standaloneTotals
    const request = ++omittedDayRequest
    if (!bucket || !load) {
      setOmittedDayState({ start, error: true })
      return
    }
    setOmittedDayState({ start })
    void load({
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      from: Math.max(bucket.start, range.start),
      to: Math.min(bucket.end - 1, range.end),
      bar: model.bar(),
    }).then(
      (result) => {
        if (omittedDayRequest === request) {
          setOmittedDayState({ start, result })
        }
      },
      () => {
        if (omittedDayRequest === request) {
          setOmittedDayState({ start, error: true })
        }
      },
    )
    onCleanup(() => {
      if (omittedDayRequest === request) {
        omittedDayRequest++
      }
    })
  })
  const currentOmittedDayState = () =>
    omittedDayState()?.start === ui.day() ? omittedDayState() : undefined
  const omittedDayScope = () => {
    const result = currentOmittedDayState()?.result
    const current = props.data()
    if (!result || !current.standalone) {
      return undefined
    }
    return selectStandaloneScope(
      {
        ...current,
        standalone: { ...current.standalone, model: result.model, agent: result.agent },
      },
      ui.focus(),
    )
  }
  const exactDayPending = () =>
    omittedDay() && !currentOmittedDayState()?.result && !currentOmittedDayState()?.error
  const exactDayUnavailable = () => omittedDay() && currentOmittedDayState()?.error === true
  const exactTotal = () =>
    ui.metric() === "cost" ? (exactScope()?.recordedUsd ?? 0) : (exactScope()?.tokens ?? 0)
  const wholeTotal = () => {
    const report = props.data().standalone?.model.totals
    return ui.metric() === "cost" ? (report?.recordedUsd ?? 0) : (report?.tokens ?? 0)
  }
  const displayedTotal = () => {
    if (exactPeriod()) {
      return exactTotal()
    }
    if (omittedDay()) {
      const selected = omittedDayScope()
      return ui.metric() === "cost" ? (selected?.recordedUsd ?? 0) : (selected?.tokens ?? 0)
    }
    return model.heroTotal()
  }
  const displayedCost = () => {
    if (exactPeriod()) {
      return exactScope()?.recordedUsd ?? 0
    }
    return omittedDay() ? (omittedDayScope()?.recordedUsd ?? 0) : model.heroRecordedCost()
  }
  const hasUsage = () => {
    if (exactPeriod()) {
      return exactScopeHasUsage(exactScope())
    }
    if (omittedDay()) {
      return exactDayPending() || exactDayUnavailable() || exactScopeHasUsage(omittedDayScope())
    }
    return model.hasUsage()
  }
  // The shown figures are for the previous period until the new one arrives: dim them after 150 ms.
  const loading = createGate(() => !samePeriod(props.data().period, ui.period()), RELOAD)
  const byModel = () => ui.group() === "model"
  createEffect(() => {
    if (!byModel() && ui.day() !== null) {
      ui.setDay(null)
    }
  })
  const pricingRequest = () => {
    const data = props.data()
    if (!samePeriod(data.period, ui.period()) || !hasUsage()) {
      return undefined
    }
    const rng = model.rng()
    let from = rng.start
    let to = rng.end
    if (ui.day() !== null) {
      const bucket = rng.buckets.find((item) => item.start === ui.day())
      if (!bucket) {
        return undefined
      }
      from = Math.max(from, bucket.start)
      to = Math.min(to, bucket.end - 1)
    }
    const selected = ui.focus()
    let focus: ApiPricingRequest["focus"]
    if (selected) {
      if (selected.kind === "model") {
        const entry = data.models[selected.index]
        if (!entry) {
          return undefined
        }
        focus =
          entry.key === OTHER_KEY
            ? {
                kind: "other",
                namedModels: data.models.filter((m) => m.key !== OTHER_KEY).map((m) => m.key),
              }
            : { kind: "model", model: entry.key }
      } else {
        const entry = data.agents[selected.index]
        if (!entry) {
          return undefined
        }
        focus =
          entry.other === true
            ? {
                kind: "other",
                namedAgents: data.agents.filter((agent) => !agent.other).map((agent) => agent.name),
              }
            : { kind: "agent", agent: entry.name }
      }
    }
    return { scope: "range", window: { from, to }, ...(focus ? { focus } : {}) } as const
  }
  const pricing = props.usage.apiPricing(pricingRequest)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && ui.day() !== null) {
      ui.setDay(null)
    }
  }
  onMount(() => document.addEventListener("keydown", onKey))
  onCleanup(() => document.removeEventListener("keydown", onKey))
  return (
    <div class="tu-totals-wrap" data-loading={loading() || undefined}>
      <Show when={totals.error()}>
        {(message) => (
          <FailedNotice label="Refresh failed" message={message()} retry={props.usage.retry} />
        )}
      </Show>
      <Hero
        total={displayedTotal()}
        metric={ui.metric()}
        period={ui.period()}
        now={props.data().now}
        clock={props.usage.now}
        onPeriod={ui.setPeriod}
        onMetric={ui.setMetric}
        pricingEnabled={props.usage.fillApiPricing()}
        hasUsage={hasUsage()}
        recordedCost={displayedCost()}
        loading={exactDayPending() || exactDayUnavailable()}
        loadingLabel={
          exactDayUnavailable()
            ? "Exact selected bucket total unavailable"
            : "Exact selected bucket total loading"
        }
        pricing={pricing.result()}
        pricingStatus={
          totals.error() ? "unavailable" : !pricingRequest() ? "loading" : pricing.status()
        }
      />
      <Show when={byModel()}>
        <FilterLine
          day={model.dayTitle()}
          onClearDay={() => ui.setDay(null)}
          focus={focusedRow(model, props.usage)}
          onClearFocus={() => ui.setFocus(null)}
          part={displayedTotal()}
          whole={props.data().standalone ? wholeTotal() : model.periodTotal()}
          metric={ui.metric()}
          loading={loading()}
          scopePending={exactDayPending()}
          scopeUnavailable={exactDayUnavailable()}
        />
      </Show>
      <Show when={props.data().standalone?.omitted}>
        <p class="tu-scope-note" role="status">
          <Show
            when={ui.day() !== null && omittedDay()}
            fallback={
              <>
                The oldest chart buckets are omitted to keep the response bounded. Full-period
                totals and the report below remain exact; chart-only figures cover retained buckets.
              </>
            }
          >
            This selected chart bucket was omitted. Its exact total is loaded separately; the
            denominator remains the full-period total.
          </Show>
        </p>
      </Show>
      <Show when={hasUsage()} fallback={<EmptyRange name={rangeName(model.rng())} />}>
        <Show
          when={byModel()}
          fallback={
            <SessionsSection
              usage={props.usage}
              data={props.data}
              model={model}
              loading={loading()}
              pricingEnabled={props.usage.fillApiPricing()}
            />
          }
        >
          <ModelSections
            model={model}
            usage={props.usage}
            loading={loading()}
            data={props.data()}
            scopeTotal={displayedTotal}
            scopeExact={() => props.data().standalone !== undefined}
            scopeOmitted={omittedDay}
            scopeMessage={() =>
              exactDayPending()
                ? "Loading exact selected total…"
                : exactDayUnavailable()
                  ? "Exact selected total unavailable"
                  : undefined
            }
          />
        </Show>
      </Show>
      <Show when={props.data().standalone}>
        {(standalone) => <ExactReport data={standalone()} />}
      </Show>
    </div>
  )
}

function ExactReport(props: { data: NonNullable<LoadedTotals["standalone"]> }) {
  return (
    <section class="tu-standalone-report" aria-label="Full-scope exact report">
      <div class="tu-section-head">
        <div class="tu-head-left">
          <h2>Full-scope exact report</h2>
          <span class="tu-dim tu-hint">
            Independent of chart slice limits · {props.data.model.totals.tokens.toLocaleString()}{" "}
            tokens · {formatRecordedUsd(props.data.model.totals.recordedUsd)}
          </span>
        </div>
      </div>
      <Show when={props.data.omitted}>
        {(omitted) => (
          <div class="tu-standalone-omissions">
            <p>
              <strong>Omitted oldest chart buckets:</strong> totals are grouped after the same model
              and agent folding used by the chart.
            </p>
            <div class="tu-standalone-report-grid">
              <ExactReportTable title="Omitted · model" report={omitted().model} />
              <ExactReportTable title="Omitted · agent" report={omitted().agent} />
            </div>
          </div>
        )}
      </Show>
      <div class="tu-standalone-report-grid">
        <ExactReportTable title="By model" report={props.data.model} />
        <ExactReportTable title="By agent" report={props.data.agent} />
      </div>
    </section>
  )
}

function ExactReportTable(props: {
  title: string
  report: NonNullable<LoadedTotals["standalone"]>["model"]
}) {
  return (
    <div>
      <h3>{props.title}</h3>
      <table class="tu-standalone-exact-table">
        <thead>
          <tr>
            <th>Name</th>
            <th class="tu-num">Tokens</th>
            <th class="tu-num">Recorded USD</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.report.groups}>
            {(group) => (
              <tr>
                <td>{group.name}</td>
                <td class="tu-num">{group.tokens.toLocaleString()}</td>
                <td class="tu-num">{formatRecordedUsd(group.recordedUsd)}</td>
              </tr>
            )}
          </For>
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td class="tu-num">{props.report.totals.tokens.toLocaleString()}</td>
            <td class="tu-num">{formatRecordedUsd(props.report.totals.recordedUsd)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/** The focused row as the filter line names it: its colour, name, and whether it is an agent. */
function focusedRow(model: TotalsModel, usage: Usage) {
  const f = usage.ui.focus()
  if (!f) {
    return undefined
  }
  const entry = f.kind === "model" ? model.models()[f.index] : model.agents()[f.index]
  return entry ? { entry, round: f.kind === "agent" } : undefined
}

/**
 * Group by Model: the period chart (or the selected day's bars), the filter line, then the donut
 * and the two tables. A click on a bar selects its day.
 */
function ModelSections(props: {
  model: TotalsModel
  usage: Usage
  loading: boolean
  data: LoadedTotals
  scopeTotal: () => number
  scopeExact: () => boolean
  scopeOmitted: () => boolean
  scopeMessage: () => string | undefined
}) {
  const { ui } = props.usage
  const m = () => props.model
  const loadingText = () =>
    props.scopeMessage() ??
    (props.loading ? countingText(periodDates(ui.period(), props.data.now)) : undefined)
  const peak = () => {
    const b = m().bars()[m().stats().peak]
    return b ? { title: b.title, total: b.total } : undefined
  }
  const name = () => m().dayTitle() ?? periodLabel(ui.period(), props.data.now).name
  const title = () => {
    const agent = m().focusedAgent()
    return agent ? `${agent.name} · ${name()}` : name()
  }
  return (
    <>
      <Chart
        title={chartTitle(m().unit(), m().bar(), props.usage.fillApiPricing())}
        readout={
          <Readout
            title={props.scopeExact() ? `${title()} · exact` : title()}
            total={props.scopeTotal()}
            average={m().stats().average}
            peak={peak()}
            metric={ui.metric()}
            perBar={perBar(m().bar())}
            loadingText={loadingText()}
            omitStats={
              props.data.standalone !== undefined &&
              (ui.day() !== null || props.data.standalone.omitted !== null)
            }
          />
        }
        bars={m().bars()}
        max={m().max()}
        metric={ui.metric()}
        entries={m().models()}
        focus={m().focusedModel() ?? null}
        activeIndex={ui.hover() ?? -1}
        labelStep={m().labelStep()}
        loading={props.loading}
        onHover={ui.setHover}
        selected={m().dayIndex()}
        onPick={(i) => {
          const start = m().bars()[i]?.start
          if (start !== undefined) {
            ui.setDay(pickDay(ui.day(), start))
          }
        }}
        hover={ui.hover()}
        tip={(i, areaWidth) => {
          const bar = m().bars()[i]
          if (!bar) {
            return null
          }
          const placement = placeTip({
            index: i,
            count: m().bars().length,
            cardWidth: ui.narrow() ? TIP_WIDTH_NARROW : TIP_WIDTH,
            areaWidth,
          })
          return (
            <DayTip
              bar={bar}
              entries={m().models()}
              metric={ui.metric()}
              placement={placement}
              action={dayAction(m().dayIndex(), i)}
            />
          )
        }}
      />
      <Show
        when={!props.scopeOmitted()}
        fallback={
          <p class="tu-scope-note" role="status">
            This bucket has no retained chart rows. Its exact selected total is shown above; the
            tables below would not represent this bucket.
          </p>
        }
      >
        <ModelTables
          view={m()}
          metric={ui.metric()}
          focus={ui.focus()}
          onFocus={(f) => ui.setFocus(pickFocus(ui.focus(), f))}
          recordedCost={props.usage.fillApiPricing()}
        />
      </Show>
    </>
  )
}

/** The hover card's width in pixels; keep in step with `.tu-day-tip` in model-view.css. */
const TIP_WIDTH = 232
const TIP_WIDTH_NARROW = 200

/**
 * Mounted only while Group by Session is on screen, so its requests start and stop with it. The
 * The period selector scopes the session list; the map does not add day selection.
 */
function SessionsSection(props: {
  usage: Usage
  data: Accessor<LoadedTotals>
  model: TotalsModel
  loading: boolean
  pricingEnabled: boolean
}) {
  const ui = props.usage.ui
  const state = props.usage.sessions(() => props.data().models, props.model.rng)
  const sessionPricingRequest = () => {
    const current = state.current()
    if (!current || props.loading) {
      return undefined
    }
    if (!state.detailReady()) {
      return undefined
    }
    const summary = state.detailData()
    if (!sessionPricingScopeMatches(current.id, summary.id, undefined, summary.days)) {
      return undefined
    }
    const request: ApiPricingRequest = {
      scope: "session",
      rootId: current.id,
    }
    return request
  }
  const sessionPricing = props.usage.apiPricing(sessionPricingRequest)
  return (
    <Sessions
      state={state}
      model={props.model}
      metric={ui.metric()}
      narrow={ui.narrow()}
      loading={props.loading}
      agentColor={props.model.agentColorOf}
      pricingEnabled={props.pricingEnabled}
      pricing={() => sessionPricing.result()}
      pricingStatus={sessionPricing.status()}
      apiPricing={props.usage.apiPricing}
    />
  )
}
