import { createMemo, createSignal, For, Show } from "solid-js"
import { byMetric, metricValue } from "../../model/tools/aggregate.ts"
import { fmtCost, fmtCount, fmtMs } from "../../model/tools/format.ts"
import type { Metric } from "../../model/tools/types.ts"
import type { ToolAgg } from "../../tool-types.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { AggRow, Worst } from "./rows.tsx"

/**
 * Subagent dispatches, apart from the tools: their time is wall time, overlapping the work the
 * child did, so it stays out of every tool ranking and is drawn hatched. Tokens and cost are the
 * child sessions' exact figures.
 */
export function Subagents(props: {
  tool: ToolAgg | undefined
  m: Metric
  list: ListFn
  onSeeAll: (tool?: string, group?: string) => void
}) {
  const rows = createMemo(() => [...(props.tool?.groups ?? [])].sort(byMetric(props.m)))
  const [open, setOpen] = createSignal<string | null>(null)
  const [call, setCall] = createSignal<number | null>(null)
  const peak = () => (rows()[0] ? metricValue(rows()[0] as ToolAgg, props.m) : 0)
  return (
    <Show when={props.tool && props.tool.n > 0 ? props.tool : undefined}>
      {(tool) => (
        <section class="tc-section" aria-label="Subagents">
          <h4>
            Subagents
            <span class="tu-dim">
              {fmtCount(tool().n)} dispatched · {fmtCost(tool().cost)}
            </span>
          </h4>
          <ul class="tc-list">
            <For each={rows()}>
              {(a) => (
                <>
                  <AggRow
                    a={a}
                    m={props.m}
                    whole={peak()}
                    label={a.group}
                    open={open() === a.group}
                    onToggle={() => {
                      setOpen(open() === a.group ? null : a.group)
                      setCall(null)
                    }}
                  />
                  <Show when={open() === a.group}>
                    <Worst
                      tool="subagent"
                      group={a.group}
                      n={a.n}
                      m={props.m}
                      list={props.list}
                      openCall={call()}
                      onCall={setCall}
                      onSeeAll={() => props.onSeeAll("subagent", a.group)}
                    />
                  </Show>
                </>
              )}
            </For>
          </ul>
          <p class="tu-dim tc-foot">
            Time is wall time ({fmtMs(tool().ms)} in all) and runs alongside other work; tokens and
            cost are the child sessions' own.
          </p>
        </section>
      )}
    </Show>
  )
}
