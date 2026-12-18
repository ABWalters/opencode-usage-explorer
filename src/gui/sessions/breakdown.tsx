import { createEffect, createMemo, createSignal, on, Show } from "solid-js"
import { breakdownTables, onSessionDay, shareIn } from "../../model/breakdown.ts"
import { dayName } from "../../model/dates.ts"
import { pickFocus } from "../../model/model-view.ts"
import type { Focus } from "../../model/model-view.ts"
import type { Metric } from "../../model/unit.ts"
import type { ModelInfo } from "../../wire/shared.ts"
import type { Totals } from "../../wire/totals.ts"
import { NOT_ITEMISED, THIS_SESSION } from "../copy/breakdown.ts"
import type { Entry } from "../state/totals-model.ts"
import { modelColor } from "../ui/model-color.ts"
import { ModelTables } from "../totals/model-tables.tsx"
import type { BreakdownView } from "../totals/model-tables.tsx"

/**
 * A session's Breakdown tab: the Model view's donut and tables, fed from the session's own slices
 * and scoped to the selected day when there is one. A click on a row narrows the other table and
 * the donut; the focus clears when another session is opened.
 */
export function Breakdown(props: {
  slices: Totals
  /** The session summary's models: their order sets the colours, as the rest of the detail does. */
  models: Array<ModelInfo>
  /** The session the slices belong to. */
  sessionId: string
  metric: Metric
  /** The selected day's start, ms, or null for the whole session. */
  day: number | null
  /** The selected day has usage the slices left out, so the tables cannot show it. */
  notItemised: boolean
  agentColor: (name: string) => string
}) {
  const [focus, setFocus] = createSignal<Focus | null>(null)
  createEffect(
    on(
      () => props.sessionId,
      () => setFocus(null),
      { defer: true },
    ),
  )

  const tables = createMemo(() =>
    breakdownTables(
      props.slices.rows,
      { models: props.slices.models.length, agents: props.slices.agents.length },
      focus(),
      props.metric,
      onSessionDay(props.day),
    ),
  )
  const models = createMemo<Array<Entry>>(() =>
    props.slices.models.map((m) => ({
      name: m.id,
      sub: m.provider,
      color: modelColor(props.models.findIndex((x) => x.key === m.key)),
    })),
  )
  const agents = createMemo<Array<Entry>>(() =>
    props.slices.agents.map((a) => ({ name: a.name, color: props.agentColor(a.name) })),
  )
  const view: BreakdownView = {
    models,
    agents,
    modelTable: () => tables().modelTable,
    agentTable: () => tables().agentTable,
    modelSum: () => tables().modelSum,
    agentSum: () => tables().agentSum,
    share: (t, sum) => shareIn(props.metric)(t, sum),
    dayTitle: () => (props.day === null ? undefined : dayName(props.day)),
  }
  return (
    <>
      <Show when={props.notItemised}>
        <p class="tu-dim tu-breakdown-note">{NOT_ITEMISED}</p>
      </Show>
      <ModelTables
        view={view}
        metric={props.metric}
        focus={focus()}
        onFocus={(f) => setFocus(pickFocus(focus(), f))}
        scope={THIS_SESSION}
      />
    </>
  )
}
