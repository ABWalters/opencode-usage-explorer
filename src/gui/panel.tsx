import { type Accessor, type JSX, Show } from "solid-js"
import type { Totals } from "../types.ts"
import type { UsageApi } from "./api.ts"
import { Header } from "./header/header.tsx"
import { Hero } from "./header/hero.tsx"
import { Sessions } from "./sessions/sessions.tsx"
import { createTotalsModel, type TotalsModel } from "./state/totals-model.ts"
import { type Usage, useUsage } from "./state/use-usage.ts"
import { EmptyRange, LoadError, OfflineNotice, RefreshFailed } from "./states/notices.tsx"
import { TotalsSkeleton } from "./states/skeleton.tsx"
import { TotalsSections } from "./totals/totals.tsx"

export type UsageViewProps = {
  api: UsageApi
  /** CSS font family for the view. Falls back to the system monospace. */
  font?: string
  /** While this returns false, nothing is loaded and timers stop. Defaults to always visible. */
  visible?: () => boolean
  refreshMs?: number
  /** A change in this value reloads the totals at once (e.g. a machine came or went). */
  refreshOn?: () => unknown
  /** The view on first mount; the header switches it afterwards. Defaults to Totals. */
  view?: "totals" | "sessions"
  /** The machine (server id) on first mount; the selector switches it afterwards. Defaults to local. */
  machine?: string
  /** Whether the plan limits popover starts open (default: closed). Nothing is stored. */
  capacityOpen?: boolean
}

/** A self-contained token usage view. Takes no host context, so it also mounts in a plain browser page. */
export function UsageView(props: UsageViewProps) {
  const usage = useUsage(props.api, props, props.view, props.machine, props.capacityOpen)
  const { ui, totals } = usage
  return (
    <div
      class="tu-wrap"
      ref={ui.observe}
      style={props.font ? ({ "--tu-font": props.font } as JSX.CSSProperties) : undefined}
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
        fallback={<TotalsSkeleton metric={ui.metric()} narrow={ui.narrow()} />}
      >
        {(message) => <LoadError message={message()} retry={props.usage.retry} />}
      </Show>
    </Show>
  )
}

/** The loaded view: hero, then either the Totals sections or the Sessions section. */
function Body(props: { data: Accessor<Totals>; usage: Usage }) {
  const { ui, totals } = props.usage
  const model = createTotalsModel(props.data, ui)
  return (
    <>
      <Show when={totals.error()}>
        {(message) => <RefreshFailed message={message()} retry={props.usage.retry} />}
      </Show>
      <Hero
        total={model.heroTotal()}
        metric={ui.metric()}
        period={ui.period()}
        now={props.data().now}
        selected={model.selected()}
        indexing={totals.indexing() && (ui.view() !== "sessions" || !model.hasUsage())}
        onPeriod={ui.setPeriod}
        onMetric={ui.setMetric}
      />
      <Show
        when={model.hasUsage()}
        fallback={
          <Show when={!totals.indexing()}>
            <EmptyRange name={model.rng().name} />
          </Show>
        }
      >
        <Show
          when={ui.view() === "sessions"}
          fallback={
            <TotalsSections
              model={model}
              metric={ui.metric()}
              onHover={ui.setHover}
              onFocus={ui.setModel}
            />
          }
        >
          <SessionsSection usage={props.usage} data={props.data} model={model} />
        </Show>
      </Show>
    </>
  )
}

/** Mounted only while the Sessions view is on screen, so its requests start and stop with it. */
function SessionsSection(props: { usage: Usage; data: Accessor<Totals>; model: TotalsModel }) {
  const ui = props.usage.ui
  const state = props.usage.sessions(() => props.data().models, props.model.rng)
  return (
    <section class="tu-sessions" aria-label="Sessions">
      <Sessions
        state={state}
        models={props.data().models}
        range={props.model.rng()}
        metric={ui.metric()}
        narrow={ui.narrow()}
      />
    </section>
  )
}
