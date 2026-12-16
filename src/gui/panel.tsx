import { Show } from "solid-js"
import type { Accessor, JSX } from "solid-js"
import { createGate, RELOAD } from "./state/load.ts"
import { samePeriod } from "../model/period.ts"
import { Header } from "./header/header.tsx"
import { Hero } from "./header/hero.tsx"
import { Sessions } from "./sessions/sessions.tsx"
import { createTotalsModel } from "./state/totals-model.ts"
import type { TotalsModel } from "./state/totals-model.ts"
import { useUsage } from "./state/use-usage.ts"
import type { Usage, UsageOptions } from "./state/use-usage.ts"
import type { LoadedTotals } from "./state/use-totals.ts"
import { rangeName } from "./copy/period.ts"
import { EmptyRange, LoadError, OfflineNotice } from "./states/notices.tsx"
import { TotalsSkeleton } from "./states/skeleton.tsx"
import { FailedNotice } from "./ui/failed.tsx"
import { TotalsSections } from "./totals/totals.tsx"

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
function Body(props: { data: Accessor<LoadedTotals>; usage: Usage }) {
  const { ui, totals } = props.usage
  const model = createTotalsModel(props.data, ui)
  // The shown figures are for the previous period until the new one arrives: dim them after 150 ms.
  const dim = createGate(() => !samePeriod(props.data().period, ui.period()), RELOAD)
  return (
    <div class="tu-totals-wrap" data-loading={dim() || undefined}>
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
        selected={model.selected()}
        onPeriod={ui.setPeriod}
        onMetric={ui.setMetric}
      />
      <Show when={model.hasUsage()} fallback={<EmptyRange name={rangeName(model.rng())} />}>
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
    </div>
  )
}

/** Mounted only while the Sessions view is on screen, so its requests start and stop with it. */
function SessionsSection(props: {
  usage: Usage
  data: Accessor<LoadedTotals>
  model: TotalsModel
}) {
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
