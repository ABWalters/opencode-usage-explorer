import { createSignal, For, Show } from "solid-js"
import { SUBAGENT } from "../../model/tools/types.ts"
import type { ToolMetric } from "../../model/tools/types.ts"
import type { SessionDetail } from "../../model/session-detail.ts"
import type { ToolBreakdown } from "../../wire/tools.ts"
import type { ListFn, ToolCallsState } from "../state/use-tool-calls.ts"
import { fmtCalls, fmtCount, fmtValue } from "../copy/tools.ts"
import { metricValue } from "../../model/tools/aggregate.ts"
import { fmtMs } from "../../model/duration.ts"
import type { RankedTotals } from "../state/use-ranked.ts"
import { rippleCols } from "../state/ui.ts"
import { Async } from "../ui/async.tsx"
import { Breakdown } from "../tools/breakdown.tsx"
import { Matrix } from "../tools/matrix.tsx"
import { Ranked } from "../tools/ranked.tsx"
import { Subagents } from "../tools/subagents.tsx"
import { ToolCounts } from "./tool-counts.tsx"

type Ranking = { tool?: string; group?: string } | null
type View = "grouped" | "ranked"
const measureItems = [
  { id: "tokens", label: "Tokens" },
  { id: "time", label: "Time" },
  { id: "calls", label: "Calls" },
] as const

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
  const [metric, setMetric] = createSignal<ToolMetric>("tokens")
  const [view, setView] = createSignal<View>("grouped")
  const [ranking, setRanking] = createSignal<Ranking>(null)
  const [failedOnly, setFailedOnly] = createSignal(false)
  const [rankedTotals, setRankedTotals] = createSignal<RankedTotals>()
  const tool = () => ranking()?.tool ?? ""
  const amount = () => {
    const ranked = view() === "ranked" ? rankedTotals() : undefined
    if (ranked) {
      const totals = ranked
      return metric() === "calls"
        ? fmtCalls(totals.n)
        : metric() === "time"
          ? fmtMs(totals.ms)
          : `${tool() === "subagent" ? "" : "~"}${fmtCount(totals.tok)}`
    }
    if (view() === "ranked") {
      return "…"
    }
    const scope = tool() ? props.breakdown.tools.find((entry) => entry.tool === tool()) : undefined
    const group =
      ranking()?.group && scope
        ? scope.groups.find((entry) => entry.group === ranking()?.group)
        : undefined
    const selected = group ?? scope ?? props.breakdown.ordinary
    const value = metricValue(selected, metric())
    return metric() === "calls"
      ? fmtCalls(value)
      : metric() === "tokens" && tool() !== "subagent"
        ? `~${fmtCount(value)}`
        : fmtValue(selected, metric())
  }
  const noun = () =>
    metric() === "tokens"
      ? tool() === SUBAGENT
        ? "recorded model tokens"
        : "estimated result tokens"
      : metric() === "time"
        ? tool() === SUBAGENT
          ? "wall time"
          : "run time"
        : ""
  const rank = (selectedTool?: string, group?: string) => {
    setRanking({ tool: selectedTool, group })
    setView("ranked")
    queueMicrotask(() => document.getElementById("tc-tab-ranked")?.focus())
  }
  const back = () => {
    setView("grouped")
    queueMicrotask(() => document.getElementById("tc-tab-grouped")?.focus())
  }
  const allTools = () => {
    setRanking({})
    setView("grouped")
    queueMicrotask(() => document.getElementById("tc-tab-grouped")?.focus())
  }
  const key = (event: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      return
    }
    event.preventDefault()
    const next =
      event.key === "Home"
        ? "grouped"
        : event.key === "End"
          ? "ranked"
          : view() === "grouped"
            ? "ranked"
            : "grouped"
    setView(next)
    document.getElementById(`tc-tab-${next}`)?.focus()
  }
  return (
    <div class="tc-explorer">
      <div class="tc-measure">
        <span class="tu-dim">Measure</span>
        <div class="tc-seg" role="group" aria-label="Measure">
          <For each={measureItems}>
            {(item) => (
              <button
                type="button"
                aria-pressed={metric() === item.id}
                onClick={() => setMetric(item.id)}
              >
                {item.label}
              </button>
            )}
          </For>
        </div>
        <small>Tokens estimate tool results, not billed model usage.</small>
      </div>
      <Matrix
        breakdown={props.breakdown}
        metric={metric()}
        tool={tool()}
        pick={(selectedTool, selectedMetric) => {
          setRanking({ tool: selectedTool })
          setMetric(selectedMetric)
          setView("grouped")
        }}
      />
      <section class="tc-drill">
        <div class="tc-tabs-row">
          <div class="tc-tabs" role="tablist" aria-label="Call detail">
            <For
              each={
                [
                  { id: "grouped", label: "Grouped calls" },
                  { id: "ranked", label: "Ranked calls" },
                ] as const
              }
            >
              {(tab) => (
                <button
                  type="button"
                  id={`tc-tab-${tab.id}`}
                  role="tab"
                  aria-selected={view() === tab.id}
                  aria-controls="tc-tab-panel"
                  tabIndex={view() === tab.id ? 0 : -1}
                  onKeyDown={key}
                  onClick={() => setView(tab.id)}
                >
                  {tab.label}
                </button>
              )}
            </For>
          </div>
          <strong>
            {amount()} {noun()}
          </strong>
          <Show when={tool() || ranking()?.group}>
            <button type="button" class="tc-link" onClick={allTools}>
              All tools
            </button>
          </Show>
        </div>
        <div id="tc-tab-panel" role="tabpanel" aria-labelledby={`tc-tab-${view()}`}>
          <Show
            when={view() === "ranked"}
            fallback={
              <Breakdown
                breakdown={props.breakdown}
                list={props.list}
                metric={metric()}
                tool={tool()}
                group={ranking()?.group}
                onGroupPick={(selectedTool, group) => setRanking({ tool: selectedTool, group })}
                onSeeAll={rank}
              />
            }
          >
            <Ranked
              tools={props.breakdown.tools}
              list={props.list}
              metric={metric()}
              tool={tool() || undefined}
              group={ranking()?.group}
              onScope={(selectedTool, group) => setRanking({ tool: selectedTool, group })}
              failedOnly={failedOnly()}
              onFailedOnly={setFailedOnly}
              onTotals={setRankedTotals}
              onBack={back}
            />
          </Show>
        </div>
        <Subagents
          tool={props.breakdown.tools.find((entry) => entry.tool === SUBAGENT)}
          m={metric()}
          list={props.list}
          onSeeAll={rank}
        />
      </section>
    </div>
  )
}
