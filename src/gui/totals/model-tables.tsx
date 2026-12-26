import { For, Show } from "solid-js"
import { compact, format, percent, usd } from "../../model/format.ts"
import type { GroupTotals } from "../../model/buckets.ts"
import type { Focus } from "../../model/model-view.ts"
import { nextMetric, valueOf } from "../../model/unit.ts"
import type { Metric } from "../../model/unit.ts"
import { AGENT_HINT, BY_AGENT, BY_MODEL } from "../copy/group.ts"
import { unitToggle } from "../copy/unit.ts"
import type { Entry } from "../state/totals-model.ts"
import { ShareStrip } from "../ui/share-strip.tsx"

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
 * The breakdown: share strips and tables for models and agents. Each table is filtered by the
 * other table's focus; a row click focuses it through
 * `onFocus`, which decides whether the click clears it.
 */
export function ModelTables(props: {
  view: BreakdownView
  metric: Metric
  focus: Focus | null
  onFocus: (f: Focus) => void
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
        <ShareStrip
          label="Model share"
          segments={v()
            .modelTable()
            .map((t) => ({
              id: String(t.group),
              name: v().models()[t.group]?.name ?? "Unknown model",
              share: v().share(t, v().modelSum()),
              color: v().models()[t.group]?.color ?? "var(--faint)",
            }))}
          selected={props.focus?.kind === "model" ? String(props.focus.index) : undefined}
          dimOthers={props.focus?.kind === "model"}
          onSelect={(id) => props.onFocus({ kind: "model", index: Number(id) })}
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
        <ShareStrip
          label="Agent share"
          segments={v()
            .agentTable()
            .map((t) => ({
              id: String(t.group),
              name: v().agents()[t.group]?.name ?? "Unknown agent",
              share: v().share(t, v().agentSum()),
              color: v().agents()[t.group]?.color ?? "var(--faint)",
            }))}
          selected={props.focus?.kind === "agent" ? String(props.focus.index) : undefined}
          dimOthers={props.focus?.kind === "agent"}
          onSelect={(id) => props.onFocus({ kind: "agent", index: Number(id) })}
        />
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
