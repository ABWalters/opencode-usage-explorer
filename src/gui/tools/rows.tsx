import { For, Show } from "solid-js"
import { metricValue } from "../../model/tools/aggregate.ts"
import { fmtCalls, fmtCount, fmtMs, fmtValue } from "../../model/tools/format.ts"
import { WORST } from "../../model/tools/rank.ts"
import type { Metric } from "../../model/tools/types.ts"
import type { Agg } from "../../tool-types.ts"
import { createLoad } from "../state/load.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { CallLine } from "./call-line.tsx"
import { Bar, Name } from "./parts.tsx"

/** One row of a ranked list: name, share bar, value, and a chevron when it opens. */
export function AggRow(props: {
  a: Agg
  m: Metric
  whole: number
  label: string
  sub?: boolean
  mono?: boolean
  open: boolean
  onToggle: () => void
}) {
  const wall = () => props.m === "time" && props.a.tool === "subagent"
  const errors = () => props.a.errors
  return (
    <li classList={{ "tc-row": true, "tc-sub": props.sub }}>
      <button type="button" aria-expanded={props.open} onClick={props.onToggle}>
        <Name text={props.label} mono={props.mono} />
        <Bar part={metricValue(props.a, props.m)} whole={props.whole} wall={wall()} />
        <span class="tc-v">{fmtValue(props.a, props.m)}</span>
        <span class="tc-chev" aria-hidden="true">
          {props.open ? "▾" : "▸"}
        </span>
      </button>
      <Show when={props.open && props.m === "time" && props.a.tool !== "subagent"}>
        <span class="tc-note tu-dim">
          {fmtCalls(props.a.n)} · p50 {fmtMs(props.a.p50)} · p95 {fmtMs(props.a.p95)} · max{" "}
          {fmtMs(props.a.max)}
          <Show when={errors() > 0}> · {fmtCount(errors())} failed</Show>
        </span>
      </Show>
    </li>
  )
}

/**
 * The worst calls of one group under the metric, then a way into the full ranked list. They load
 * when the row opens: one small page of the server's ranking, as long as the row is open.
 */
export function Worst(props: {
  tool: string
  group: string
  n: number
  m: Metric
  list: ListFn
  openCall: number | null
  onCall: (id: number | null) => void
  onSeeAll: () => void
}) {
  const page = createLoad(
    () => ({
      sort: WORST[props.m].sort,
      tool: props.tool,
      group: props.group,
      offset: 0,
      limit: 3,
    }),
    (query) => props.list(query),
  )
  return (
    <li class="tc-worst">
      <span class="tu-dim">{WORST[props.m].head}</span>
      <Show
        when={page.data()}
        fallback={
          <p class="tu-dim">
            {page.error() ? `Couldn't load calls: ${page.error()}` : "Loading calls…"}{" "}
            <Show when={page.error()}>
              <button type="button" class="tu-retry" onClick={page.retry}>
                Retry
              </button>
            </Show>
          </p>
        }
      >
        {(p) => (
          <ul>
            <For each={p().calls}>
              {(c) => (
                <CallLine
                  call={c}
                  m={props.m}
                  open={props.openCall === c.id}
                  onToggle={() => props.onCall(props.openCall === c.id ? null : c.id)}
                />
              )}
            </For>
          </ul>
        )}
      </Show>
      <Show when={props.n > 3}>
        <button type="button" class="tc-link" onClick={props.onSeeAll}>
          See all {fmtCount(props.n)} →
        </button>
      </Show>
    </li>
  )
}
