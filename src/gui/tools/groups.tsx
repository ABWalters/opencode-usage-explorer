import { createMemo, createSignal, For, Show } from "solid-js"
import { byMetric, peakOf } from "../../model/tools/aggregate.ts"
import type { ToolMetric } from "../../model/tools/types.ts"
import type { ToolAgg } from "../../tool-types.ts"
import { TOP_ROWS } from "../state/ui.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { GroupRow, MoreRow } from "./rows.tsx"
import { Worst } from "./worst.tsx"

/** The groups inside one open tool; a tool with a single group opens straight onto its calls. */
export function Groups(props: {
  tool: ToolAgg
  m: ToolMetric
  list: ListFn
  onSeeAll: (tool: string, group?: string) => void
}) {
  const groups = createMemo(() => [...props.tool.groups].sort(byMetric(props.m)))
  const [group, setGroup] = createSignal<string | null>(groups()[0]?.group ?? null)
  const [all, setAll] = createSignal(false)
  const [call, setCall] = createSignal<number | null>(null)
  const shown = () => (all() ? groups() : groups().slice(0, TOP_ROWS))
  const peak = () => peakOf(groups(), props.m)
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
          <GroupRow
            a={g}
            tool={props.tool.tool}
            m={props.m}
            whole={peak()}
            mono
            sub
            open={group() === g.group}
            onToggle={() => setGroup(group() === g.group ? null : g.group)}
            list={props.list}
            onSeeAll={() => props.onSeeAll(props.tool.tool, g.group)}
          />
        )}
      </For>
      <Show when={!all() && props.tool.groupTotal > TOP_ROWS}>
        <MoreRow
          count={props.tool.groupTotal - TOP_ROWS}
          noun="groups"
          sub
          onClick={() => setAll(true)}
        />
      </Show>
    </Show>
  )
}
