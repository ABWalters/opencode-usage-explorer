import { createSignal, Show } from "solid-js"
import type { SessionDetail } from "../../model/session-detail.ts"
import type { ToolBreakdown } from "../../tool-types.ts"
import type { ListFn, ToolCallsState } from "../state/use-tool-calls.ts"
import { LoadFailed } from "../states/notices.tsx"
import { heatWeeks, RippleGrid } from "../states/skeleton.tsx"
import { Breakdown } from "../tools/breakdown.tsx"
import { Ranked } from "../tools/ranked.tsx"
import { ToolCounts } from "./tool-counts.tsx"

type Ranking = { tool?: string; group?: string } | null

/** The Tool calls tab: the metric breakdown, with the ranked call list one click below it. */
export function ToolCalls(props: { d: SessionDetail; state: ToolCallsState; narrow: boolean }) {
  return (
    <Show
      when={props.state.data()}
      keyed
      fallback={
        <Show
          when={props.state.error()}
          fallback={<Loading state={props.state} narrow={props.narrow} />}
        >
          {(message) => (
            <>
              <LoadFailed
                label="Couldn't load tool calls"
                message={message()}
                retry={props.state.retry}
              />
              <ToolCounts d={props.d} />
            </>
          )}
        </Show>
      }
    >
      {(breakdown) => <Loaded breakdown={breakdown} list={props.state.list} />}
    </Show>
  )
}

function Loading(props: { state: ToolCallsState; narrow: boolean }) {
  return (
    <Show when={props.state.skeleton()}>
      <RippleGrid cols={heatWeeks(props.narrow)} rows={4} label="Loading tool calls" />
    </Show>
  )
}

function Loaded(props: { breakdown: ToolBreakdown; list: ListFn }) {
  const [ranking, setRanking] = createSignal<Ranking>(null)
  return (
    <Show
      when={ranking()}
      fallback={
        <Breakdown
          breakdown={props.breakdown}
          list={props.list}
          onSeeAll={(tool, group) => setRanking({ tool, group })}
        />
      }
    >
      {(r) => (
        <Ranked
          tools={props.breakdown.tools}
          list={props.list}
          tool={r().tool}
          group={r().group}
          onBack={() => setRanking(null)}
        />
      )}
    </Show>
  )
}
