import { For, Show } from "solid-js"
import { compact, format, percent, usd } from "../../model/format.ts"
import type { GroupTotals } from "../../model/buckets.ts"
import type { Focus } from "../../model/model-view.ts"
import { nextMetric, valueOf } from "../../model/unit.ts"
import type { Metric } from "../../model/unit.ts"
import { AGENT_HINT, BY_AGENT, BY_MODEL } from "../copy/group.ts"
import { unitToggle } from "../copy/unit.ts"
import type { Entry } from "../state/totals-model.ts"

/**
 * What the breakdown tables read: each table's entries, sorted rows and total, the share of a row
 * in its table, and the selected day's title. The Model view and a session's Breakdown tab both
 * pass one, so the tables are drawn once.
 */
export type BreakdownView = {
  models: () => Array<Entry>
  agents: () => Array<Entry>
  modelTable: () => Array<GroupTotals>
  agentTable: () => Array<GroupTotals>
  modelSum: () => GroupTotals
  agentSum: () => GroupTotals
  share: (t: GroupTotals, sum: GroupTotals) => number
  /** The selected day's title ("Wed 16 Dec"), or undefined when the whole period is shown. */
  dayTitle: () => string | undefined
}

/**
 * The breakdown: the donut of the model split, beside By model (the table is its legend), then By
 * agent. Each table is filtered by the other table's focus; a row click focuses it through
 * `onFocus`, which decides whether the click clears it.
 */
export function ModelTables(props: {
  view: BreakdownView
  metric: Metric
  focus: Focus | null
  onFocus: (f: Focus) => void
  /** The donut's caption when no day is selected: the period's name, or the session's. */
  scope: string
  recordedCost?: boolean
}) {
  const v = () => props.view
  return (
    <>
      <section class="tu-models">
        <div class="tu-section-head">
          <div class="tu-head-left">
            <h2>
              {BY_MODEL}
              {v().dayTitle() ? ` · ${v().dayTitle()}` : ""}
            </h2>
          </div>
        </div>
        <div class="tu-model-split">
          <Donut
            entries={v().models()}
            rows={v().modelTable()}
            metric={props.metric}
            focus={props.focus}
            kind="model"
            caption={v().dayTitle() ?? props.scope}
          />
          <UsageTable
            kind="model"
            entries={v().models()}
            rows={v().modelTable()}
            sum={v().modelSum()}
            share={v().share}
            metric={props.metric}
            focus={props.focus}
            onFocus={props.onFocus}
            counts={false}
            recordedCost={props.recordedCost}
          />
        </div>
      </section>
      <section class="tu-models">
        <div class="tu-section-head">
          <div class="tu-head-left">
            <h2>
              {BY_AGENT}
              {v().dayTitle() ? ` · ${v().dayTitle()}` : ""}
            </h2>
            <Show when={v().dayTitle() === undefined}>
              <span class="tu-dim tu-hint">{AGENT_HINT}</span>
            </Show>
          </div>
        </div>
        <UsageTable
          kind="agent"
          entries={v().agents()}
          rows={v().agentTable()}
          sum={v().agentSum()}
          share={v().share}
          metric={props.metric}
          focus={props.focus}
          onFocus={props.onFocus}
          counts={v().dayTitle() === undefined}
          recordedCost={props.recordedCost}
        />
      </section>
    </>
  )
}

/** One breakdown table: name, the unit, share, output, cache and the other unit, then a total. */
function UsageTable(props: {
  kind: "model" | "agent"
  entries: Array<Entry>
  rows: Array<GroupTotals>
  sum: GroupTotals
  share: (t: GroupTotals, sum: GroupTotals) => number
  metric: Metric
  focus: Focus | null
  onFocus: (f: Focus) => void
  /** Show the agent's session count under its name (per period only). */
  counts: boolean
  recordedCost?: boolean
}) {
  const other = (t: GroupTotals) => (props.metric === "cost" ? compact(t.tokens) : usd(t.cost))
  const mine = () => props.focus?.kind === props.kind
  return (
    <table class="tu-rows">
      <thead>
        <tr>
          <th>{props.kind === "model" ? "Model" : "Agent"}</th>
          <th class="tu-num">{unitToggle(props.metric, props.recordedCost).label}</th>
          <th>Share</th>
          <th class="tu-num tu-wide">Output</th>
          <th class="tu-num tu-wide">Cache</th>
          <th class="tu-num">{unitToggle(nextMetric(props.metric), props.recordedCost).label}</th>
        </tr>
      </thead>
      <tbody>
        <For each={props.rows}>
          {(t) => {
            const e = () => props.entries[t.group]
            const on = () => mine() && props.focus?.index === t.group
            return (
              <tr
                style={{ "--c": e()?.color }}
                data-selected={on() || undefined}
                data-dim={(mine() && !on()) || undefined}
              >
                <td>
                  <button
                    type="button"
                    aria-pressed={on()}
                    aria-label={`Focus ${e()?.name}`}
                    onClick={() => props.onFocus({ kind: props.kind, index: t.group })}
                  >
                    <i
                      class={props.kind === "agent" ? "tu-round" : undefined}
                      style={{ background: e()?.color }}
                    />
                    <span>{e()?.name}</span>
                    <Show when={e()?.sub && (props.kind === "model" || props.counts)}>
                      <small>{e()?.sub}</small>
                    </Show>
                  </button>
                </td>
                <td class="tu-num">{format(valueOf(t, props.metric), props.metric)}</td>
                <td>
                  <span class="tu-share-bar">
                    <i
                      style={{
                        width: `${props.share(t, props.sum) * 100}%`,
                        background: e()?.color,
                      }}
                    />
                  </span>
                  {String(percent(props.share(t, props.sum), 1)).padStart(3, "\u00a0")}%
                </td>
                <td class="tu-num tu-wide">{compact(t.output)}</td>
                <td class="tu-num tu-wide">{compact(t.cache)}</td>
                <td class="tu-num tu-dim">{other(t)}</td>
              </tr>
            )
          }}
        </For>
      </tbody>
      <tfoot>
        <tr>
          <td>Total</td>
          <td class="tu-num">{format(valueOf(props.sum, props.metric), props.metric)}</td>
          <td aria-hidden="true" />
          <td class="tu-num tu-wide">{compact(props.sum.output)}</td>
          <td class="tu-num tu-wide">{compact(props.sum.cache)}</td>
          <td class="tu-num">{other(props.sum)}</td>
        </tr>
      </tfoot>
    </table>
  )
}

/** The split as a ring: one arc per row, in the table's order. A focused row keeps its arc lit. */
function Donut(props: {
  entries: Array<Entry>
  rows: Array<GroupTotals>
  metric: Metric
  focus: Focus | null
  kind: "model" | "agent"
  caption: string
}) {
  const sum = () => props.rows.reduce((n, t) => n + valueOf(t, props.metric), 0)
  const GAP = 0.8
  const arcs = () => {
    let at = 0
    return props.rows.map((t) => {
      const len = sum() > 0 ? (valueOf(t, props.metric) / sum()) * 100 : 0
      const arc = { t, at, len: Math.max(len - GAP, 0.4) }
      at += len
      return arc
    })
  }
  const mine = () => props.focus?.kind === props.kind
  return (
    <figure class="tu-donut" aria-label={`${props.caption} by model`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle class="tu-donut-track" cx="50" cy="50" r="40" pathLength="100" />
        <For each={arcs()}>
          {(a) => (
            <circle
              cx="50"
              cy="50"
              r="40"
              pathLength="100"
              stroke={props.entries[a.t.group]?.color}
              stroke-dasharray={`${a.len} ${100 - a.len}`}
              stroke-dashoffset={`${25 - a.at}`}
              data-dim={(mine() && props.focus?.index !== a.t.group) || undefined}
            />
          )}
        </For>
      </svg>
      <figcaption>
        <b>{format(sum(), props.metric)}</b>
        <span class="tu-dim">{props.caption}</span>
      </figcaption>
    </figure>
  )
}
