import { createMemo, createSignal, For, Show } from "solid-js"
import { usd } from "../../model/format.ts"
import { byMetric, peakOf } from "../../model/tools/aggregate.ts"
import { fmtMs } from "../../model/duration.ts"
import { SUBAGENT } from "../../model/tools/types.ts"
import type { ToolMetric } from "../../model/tools/types.ts"
import type { ToolAgg } from "../../wire/tools.ts"
import { fmtCount } from "../copy/tools.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { GroupRow } from "./rows.tsx"

/**
 * Subagent dispatches, apart from the tools: their time is wall time, overlapping the work the
 * child did, so it stays out of every tool ranking and is drawn hatched. Tokens and cost are the
 * child sessions' exact figures.
 */
export function Subagents(props: {
  tool: ToolAgg | undefined
  m: ToolMetric
  list: ListFn
  onSeeAll: (tool?: string, group?: string) => void
}) {
  const rows = createMemo(() => [...(props.tool?.groups ?? [])].sort(byMetric(props.m)))
  const [open, setOpen] = createSignal<string | null>(null)
  const peak = () => peakOf(rows(), props.m)
  return (
    <Show when={props.tool && props.tool.n > 0 ? props.tool : undefined}>
      {(tool) => (
        <section class="tc-section" aria-label="Subagents">
          <h4>
            Subagents
            <span class="tu-dim">
              {fmtCount(tool().n)} dispatched · {usd(tool().cost)}
            </span>
          </h4>
          <ul class="tc-list">
            <For each={rows()}>
              {(a) => (
                <GroupRow
                  a={a}
                  tool={SUBAGENT}
                  m={props.m}
                  whole={peak()}
                  open={open() === a.group}
                  onToggle={() => setOpen(open() === a.group ? null : a.group)}
                  list={props.list}
                  onSeeAll={() => props.onSeeAll(SUBAGENT, a.group)}
                />
              )}
            </For>
          </ul>
          <p class="tu-dim tc-foot">
            Child tool calls count above; dispatches do not. Child wall time ({fmtMs(tool().ms)} in
            all) can overlap other work. Tokens and cost are the child's recorded model usage.
          </p>
        </section>
      )}
    </Show>
  )
}
