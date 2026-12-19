import { onCleanup, onMount, Show } from "solid-js"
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
import { SESSION_FILTER_HINT } from "./copy/session-map.ts"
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
        <Header usage={usage} controls={!usage.offline()} />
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

/**
 * The loaded view: hero, filter line, then the grouping's figures. The hero and the filter line
 * follow the selected day in both groupings; only Model has a focused row to name.
 */
function Body(props: { data: Accessor<LoadedTotals>; usage: Usage }) {
  const { ui, totals } = props.usage
  const model = createTotalsModel(props.data, ui)
  // The shown figures are for the previous period until the new one arrives: dim them after 150 ms.
  const loading = createGate(() => !samePeriod(props.data().period, ui.period()), RELOAD)
  const byModel = () => ui.group() === "model"
  const pricingRequest = () => {
    const data = props.data()
    if (!samePeriod(data.period, ui.period()) || !model.hasUsage()) return undefined
    const rng = model.rng()
    let from = rng.start
    let to = rng.end
    if (ui.day() !== null) {
      const bucket = rng.buckets.find((item) => item.start === ui.day())
      if (!bucket) return undefined
      from = Math.max(from, bucket.start)
      to = Math.min(to, bucket.end - 1)
    }
    const selected = ui.focus()
    let focus: ApiPricingRequest["focus"]
    if (selected) {
      if (selected.kind === "model") {
        const entry = data.models[selected.index]
        if (!entry) return undefined
        focus =
          entry.key === OTHER_KEY
            ? {
                kind: "other",
                namedModels: data.models.filter((m) => m.key !== OTHER_KEY).map((m) => m.key),
              }
            : { kind: "model", model: entry.key }
      } else {
        const entry = data.agents[selected.index]
        if (!entry) return undefined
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
        total={model.heroTotal()}
        metric={ui.metric()}
        period={ui.period()}
        now={props.data().now}
        onPeriod={ui.setPeriod}
        onMetric={ui.setMetric}
        pricingEnabled={props.usage.fillApiPricing()}
        hasUsage={model.hasUsage()}
        recordedCost={model.heroRecordedCost()}
        pricing={pricing.result()}
        pricingStatus={
          totals.error() ? "unavailable" : !pricingRequest() ? "loading" : pricing.status()
        }
      />
      <FilterLine
        day={model.dayTitle()}
        onClearDay={() => ui.setDay(null)}
        focus={byModel() ? focusedRow(model, props.usage) : undefined}
        onClearFocus={() => ui.setFocus(null)}
        hint={byModel() ? undefined : SESSION_FILTER_HINT}
        part={model.heroTotal()}
        whole={model.periodTotal()}
        metric={ui.metric()}
        loading={loading()}
      />
      <Show when={model.hasUsage()} fallback={<EmptyRange name={rangeName(model.rng())} />}>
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
          />
        </Show>
      </Show>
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
}) {
  const { ui } = props.usage
  const m = () => props.model
  const loadingText = () =>
    props.loading ? countingText(periodDates(ui.period(), props.data.now)) : undefined
  const peak = () => {
    const b = m().bars()[m().stats().peak]
    return b ? { title: b.title, total: b.total } : undefined
  }
  const name = () => periodLabel(ui.period(), props.data.now).name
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
            title={title()}
            total={m().stats().sum}
            average={m().stats().average}
            peak={peak()}
            metric={ui.metric()}
            perBar={perBar(m().bar())}
            loadingText={loadingText()}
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
      <ModelTables
        view={m()}
        metric={ui.metric()}
        focus={ui.focus()}
        onFocus={(f) => ui.setFocus(pickFocus(ui.focus(), f))}
        scope={name()}
        recordedCost={props.usage.fillApiPricing()}
      />
    </>
  )
}

/** The hover card's width in pixels; keep in step with `.tu-day-tip` in model-view.css. */
const TIP_WIDTH = 232
const TIP_WIDTH_NARROW = 200

/**
 * Mounted only while Group by Session is on screen, so its requests start and stop with it. The
 * day strip picks the same selected day as the Model view.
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
    if (!current || props.loading) return undefined
    if (!state.detailReady()) return undefined
    const dayIndex = props.model.bar() === "day" ? props.model.dayIndex() : null
    const selectedDay =
      dayIndex === null || dayIndex === undefined ? undefined : props.model.rng().buckets[dayIndex]
    const summary = state.detailData()
    if (!sessionPricingScopeMatches(current.id, summary.id, selectedDay, summary.days)) {
      return undefined
    }
    const request: ApiPricingRequest = {
      scope: "session",
      rootId: current.id,
      ...(props.model.bar() === "day" && selectedDay
        ? { window: { from: selectedDay.start, to: selectedDay.end } }
        : {}),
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
      hover={ui.hover()}
      onHover={ui.setHover}
      onPickDay={(start) => ui.setDay(pickDay(ui.day(), start))}
      agentColor={props.model.agentColorOf}
      pricingEnabled={props.pricingEnabled}
      pricing={() => sessionPricing.result()}
      pricingStatus={sessionPricing.status()}
      apiPricing={props.usage.apiPricing}
    />
  )
}
