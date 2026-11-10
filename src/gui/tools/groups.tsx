import { createMemo, createSignal, For, Show } from "solid-js"
import { byMetric, metricValue } from "../../model/tools/aggregate.ts"
import { fmtCount } from "../../model/tools/format.ts"
import type { Metric } from "../../model/tools/types.ts"
import type { Agg, ToolAgg } from "../../tool-types.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { AggRow, Worst } from "./rows.tsx"

const TOP = 8

/** The groups inside one open tool; a tool with a single group opens straight onto its calls. */
export function Groups(props: {
  tool: ToolAgg
  m: Metric
  list: ListFn
  onSeeAll: (tool: string, group?: string) => void
}) {
  const groups = createMemo(() => [...props.tool.groups].sort(byMetric(props.m)))
  const [group, setGroup] = createSignal<string | null>(groups()[0]?.group ?? null)
  const [all, setAll] = createSignal(false)
  const [call, setCall] = createSignal<number | null>(null)
  const shown = () => (all() ? groups() : groups().slice(0, TOP))
  const peak = () => groups().reduce((n, g) => Math.max(n, metricValue(g, props.m)), 0)
  const flip = (g: Agg) => {
    setGroup(group() === g.group ? null : g.group)
    setCall(null)
  }
  return (
    <Show
      when={props.tool.groupTotal > 1}
      fallback={
        <Show when={groups()[0]}>
          {(only) => (
            <Worst
              tool={props.tool.tool}
              group={only().group}
              n={only().n}
              m={props.m}
              list={props.list}
              openCall={call()}
              onCall={setCall}
              onSeeAll={() => props.onSeeAll(props.tool.tool)}
            />
          )}
        </Show>
      }
    >
      <For each={shown()}>
        {(g) => (
          <>
            <AggRow
              a={g}
              m={props.m}
              whole={peak()}
              label={g.group}
              mono
              sub
              open={group() === g.group}
              onToggle={() => flip(g)}
            />
            <Show when={group() === g.group}>
              <Worst
                tool={props.tool.tool}
                group={g.group}
                n={g.n}
                m={props.m}
                list={props.list}
                openCall={call()}
                onCall={setCall}
                onSeeAll={() => props.onSeeAll(props.tool.tool, g.group)}
              />
            </Show>
          </>
        )}
      </For>
      <Show when={!all() && props.tool.groupTotal > TOP}>
        <li class="tc-row tc-sub">
          <button type="button" class="tc-link" onClick={() => setAll(true)}>
            + {fmtCount(props.tool.groupTotal - TOP)} more groups
          </button>
        </li>
      </Show>
    </Show>
  )
}
