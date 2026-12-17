import { createMemo, createSignal, For, Show } from "solid-js"
import { byMetric, peakOf } from "../../model/tools/aggregate.ts"
import { isShell, SUBAGENT } from "../../model/tools/types.ts"
import type { ToolMetric } from "../../model/tools/types.ts"
import type { ToolBreakdown } from "../../wire/tools.ts"
import { METRIC_ITEMS } from "../copy/tools.ts"
import { TOP_ROWS } from "../state/ui.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { Groups } from "./groups.tsx"
import { Hint } from "./hint.tsx"
import { Seg } from "./parts.tsx"
import { AggRow, MoreRow } from "./rows.tsx"
import { Subagents } from "./subagents.tsx"

/**
 * The Tool calls tab: one list under a Calls / Time / Est. tokens switch. A tool opens into its
 * groups, a group into its three worst calls, and "See all" into the ranked list.
 */
export function Breakdown(props: {
  breakdown: ToolBreakdown
  list: ListFn
  onSeeAll: (tool?: string, group?: string) => void
}) {
  const [metric, setMetric] = createSignal<ToolMetric>("time")
  const tools = createMemo(() => props.breakdown.tools.filter((t) => t.tool !== SUBAGENT))
  const rows = createMemo(() => [...tools()].sort(byMetric(metric())))
  const [tool, setTool] = createSignal<string | null>(
    [...tools()].sort(byMetric("calls")).find((t) => isShell(t))?.tool ??
      [...tools()].sort(byMetric("calls"))[0]?.tool ??
      null,
  )
  const peak = () => peakOf(rows(), metric())
  const [all, setAll] = createSignal(false)
  const shown = () => (all() ? rows() : rows().slice(0, TOP_ROWS))
  return (
    <div class="tc-stack">
      <div class="tc-bar-row">
        <Seg label="Metric" items={METRIC_ITEMS} value={metric()} onPick={setMetric} />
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
        <Show when={!all() && rows().length > TOP_ROWS}>
          <MoreRow count={rows().length - TOP_ROWS} noun="tools" onClick={() => setAll(true)} />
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
