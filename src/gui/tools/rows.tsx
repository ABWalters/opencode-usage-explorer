import { createSignal, Show } from "solid-js"
import { metricValue } from "../../model/tools/aggregate.ts"
import { fmtMs } from "../../model/duration.ts"
import { isSub } from "../../model/tools/types.ts"
import type { ToolMetric } from "../../model/tools/types.ts"
import type { Agg } from "../../wire/tools.ts"
import { fmtCalls, fmtCount, fmtValue } from "../copy/tools.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { Bar, Name } from "./parts.tsx"
import { Worst } from "./worst.tsx"

/** One row of a ranked list: name, share bar, value, and a chevron when it opens. */
export function AggRow(props: {
  a: Agg
  m: ToolMetric
  whole: number
  label: string
  sub?: boolean
  mono?: boolean
  open: boolean
  onToggle: () => void
}) {
  const wall = () => props.m === "time" && isSub(props.a)
  const errors = () => props.a.errors
  return (
    <li classList={{ "tc-row": true, "tc-sub": props.sub }}>
      <button type="button" aria-expanded={props.open} onClick={props.onToggle}>
        <Name text={props.label} mono={props.mono} />
        <Bar part={metricValue(props.a, props.m)} whole={props.whole} wall={wall()} />
        <span class="tc-v">{fmtValue(props.a, props.m)}</span>
        <Show when={errors() > 0}>
          <span class="tc-errors">{fmtCount(errors())} failed</span>
        </Show>
        <span class="tc-chev" aria-hidden="true">
          {props.open ? "▾" : "▸"}
        </span>
      </button>
      <Show when={props.open && props.m === "time" && !isSub(props.a)}>
        <span class="tc-note tu-dim">
          {fmtCalls(props.a.n)} · p50 {fmtMs(props.a.p50)} · p95 {fmtMs(props.a.p95)} · max{" "}
          {fmtMs(props.a.max)}
        </span>
      </Show>
    </li>
  )
}

/** A row of a list that is cut short: "+ N more", and a click shows the rest. */
export function MoreRow(props: {
  count: number
  noun: string
  sub?: boolean
  onClick: () => void
}) {
  return (
    <li classList={{ "tc-row": true, "tc-sub": props.sub }}>
      <button type="button" class="tc-link" onClick={props.onClick}>
        + {fmtCount(props.count)} more {props.noun}
      </button>
    </li>
  )
}

/**
 * A group that opens onto its worst calls: its row, then while open the `Worst` calls and a way
 * into the full ranked list. Opening or closing the row starts with no call open.
 */
export function GroupRow(props: {
  a: Agg
  tool: string
  m: ToolMetric
  whole: number
  mono?: boolean
  sub?: boolean
  open: boolean
  onToggle: () => void
  list: ListFn
  onSeeAll: () => void
}) {
  const [call, setCall] = createSignal<number | null>(null)
  return (
    <>
      <AggRow
        a={props.a}
        m={props.m}
        whole={props.whole}
        label={props.a.group}
        mono={props.mono}
        sub={props.sub}
        open={props.open}
        onToggle={() => {
          setCall(null)
          props.onToggle()
        }}
      />
      <Show when={props.open}>
        <Worst
          tool={props.tool}
          group={props.a.group}
          n={props.a.n}
          m={props.m}
          list={props.list}
          openCall={call()}
          onCall={setCall}
          onSeeAll={props.onSeeAll}
        />
      </Show>
    </>
  )
}
