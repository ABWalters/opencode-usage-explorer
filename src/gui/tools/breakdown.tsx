import { createMemo, createSignal, For, Show } from "solid-js"
import { byMetric, METRICS, metricValue } from "../../model/tools/aggregate.ts"
import type { Metric } from "../../model/tools/types.ts"
import { SUBAGENT } from "../../model/tools/types.ts"
import type { ToolAgg, ToolBreakdown } from "../../tool-types.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { Groups } from "./groups.tsx"
import { Hint } from "./hint.tsx"
import { Seg } from "./parts.tsx"
import { AggRow } from "./rows.tsx"
import { Subagents } from "./subagents.tsx"

const TOP = 8

/**
 * The Tool calls tab: one list under a Calls / Time / Est. tokens switch. A tool opens into its
 * groups, a group into its three worst calls, and "See all" into the ranked list.
 */
export function Breakdown(props: {
  breakdown: ToolBreakdown
  list: ListFn
  onSeeAll: (tool?: string, group?: string) => void
}) {
  const [metric, setMetric] = createSignal<Metric>("time")
  const tools = createMemo(() => props.breakdown.tools.filter((t) => t.tool !== SUBAGENT))
  const rows = createMemo(() => [...tools()].sort(byMetric(metric())))
  const [tool, setTool] = createSignal<string | null>(
    [...tools()].sort(byMetric("calls")).find((t) => t.tool === "shell")?.tool ??
      [...tools()].sort(byMetric("calls"))[0]?.tool ??
      null,
  )
  const peak = () => (rows()[0] ? metricValue(rows()[0] as ToolAgg, metric()) : 0)
  const [all, setAll] = createSignal(false)
  const shown = () => (all() ? rows() : rows().slice(0, TOP))
  return (
    <div class="tc-stack">
      <div class="tc-bar-row">
        <Seg label="Metric" items={METRICS} value={metric()} onPick={setMetric} />
        <button type="button" class="tc-link" onClick={() => props.onSeeAll()}>
          Ranked calls →
        </button>
      </div>
      <ul class="tc-list">
        <For each={shown()}>
          {(t) => (
            <>
              <AggRow
                a={t}
                m={metric()}
                whole={peak()}
                label={t.tool}
                open={tool() === t.tool}
                onToggle={() => setTool(tool() === t.tool ? null : t.tool)}
              />
              <Show when={tool() === t.tool}>
                <Groups tool={t} m={metric()} list={props.list} onSeeAll={props.onSeeAll} />
              </Show>
            </>
          )}
        </For>
        <Show when={!all() && rows().length > TOP}>
          <li class="tc-row">
            <button type="button" class="tc-link" onClick={() => setAll(true)}>
              + {rows().length - TOP} more tools
            </button>
          </li>
        </Show>
      </ul>
      <Show when={props.breakdown.hint}>{(h) => <Hint hint={h()} />}</Show>
      <Subagents
        tool={props.breakdown.tools.find((t) => t.tool === SUBAGENT)}
        m={metric()}
        list={props.list}
        onSeeAll={props.onSeeAll}
      />
    </div>
  )
}
