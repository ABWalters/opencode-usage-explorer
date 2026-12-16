import { createSignal, Show } from "solid-js"
import type { SessionDetail } from "../../model/session-detail.ts"
import type { ToolBreakdown } from "../../wire/tools.ts"
import type { ListFn, ToolCallsState } from "../state/use-tool-calls.ts"
import { rippleCols } from "../state/ui.ts"
import { Async } from "../ui/async.tsx"
import { Breakdown } from "../tools/breakdown.tsx"
import { Ranked } from "../tools/ranked.tsx"
import { ToolCounts } from "./tool-counts.tsx"

type Ranking = { tool?: string; group?: string } | null

/** The Tool calls tab: the metric breakdown, with the ranked call list one click below it. */
export function ToolCalls(props: { d: SessionDetail; state: ToolCallsState; narrow: boolean }) {
  return (
    <>
      <Async
        ready={!!props.state.data()}
        error={props.state.error()}
        skeleton={props.state.skeleton()}
        cols={rippleCols(props.narrow)}
        rows={4}
        loading="Loading tool calls"
        failed="Couldn't load tool calls"
        retry={props.state.retry}
      >
        <Show when={props.state.data()} keyed>
          {(breakdown) => <Loaded breakdown={breakdown} list={props.state.list} />}
        </Show>
      </Async>
      <Show when={!props.state.data() && props.state.error()}>
        <ToolCounts d={props.d} />
      </Show>
    </>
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
