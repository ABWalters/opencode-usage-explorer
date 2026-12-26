import { For, Show } from "solid-js"
import { compact, percent, usd } from "../../model/format.ts"
import { isNode } from "../ui/is-node.ts"
import type { GroupTotals } from "../../model/buckets.ts"
import type { Focus } from "../../model/model-view.ts"
import type { Metric } from "../../model/unit.ts"
import { BY_AGENT, BY_MODEL } from "../copy/group.ts"
import type { Entry } from "../state/totals-model.ts"
import { ShareStrip } from "../ui/share-strip.tsx"
import { AgentInfo, CostInfo } from "../ui/cost-info.tsx"
import type { PricingStatus } from "../ui/cost-info.tsx"
import type { ApiPricingResult } from "../../wire/api-pricing.ts"
import {
  modelCostAmount,
  modelCostRows,
  modelCostShare,
  modelCostTotal,
  rankModelCost,
} from "../../model/model-cost.ts"
import type { ModelCostRow } from "../../model/model-cost.ts"

/** The Model view and session Breakdown use the same tables and focus rules. */
export type BreakdownView = {
  models: () => Array<Entry>
  agents: () => Array<Entry>
  modelTable: () => Array<GroupTotals>
  agentTable: () => Array<GroupTotals>
  modelSum: () => GroupTotals
  agentSum: () => GroupTotals
  share: (t: GroupTotals, sum: GroupTotals) => number
  dayTitle: () => string | undefined
}

export function ModelTables(props: {
  view: BreakdownView
  metric: Metric
  focus: Focus | null
  onFocus: (f: Focus) => void
  pricingEnabled?: boolean
  pricing?: ApiPricingResult
  pricingStatus?: PricingStatus
  showAgentInfo?: boolean
}) {
  const v = () => props.view
  const costRows = () =>
    modelCostRows(
      v().modelTable(),
      v()
        .models()
        .map((entry) => entry.key),
      props.pricing?.models,
      props.pricingEnabled === true && !props.pricingStatus,
    )
  const rankedCostRows = () => rankModelCost(costRows())
  const costTotal = () => modelCostTotal(costRows())
  const costAmount = () => modelCostAmount(costRows())
  const costInfoPricing = () => ({
    cost: props.pricing?.cost ?? 0,
    priced: props.pricing?.priced ?? 0,
    unpriced: props.pricing?.unpriced ?? 0,
    unknownRoute: props.pricing?.unknownRoute ?? 0,
    eligible: props.pricing?.eligible ?? 0,
    stale: props.pricing?.stale ?? false,
    ...(props.pricing?.fetchedAt === undefined ? {} : { fetchedAt: props.pricing.fetchedAt }),
  })
  const costShare = (row: ModelCostRow) => modelCostShare(row, costTotal())
  const selectedModel = () =>
    props.focus?.kind === "model" ? String(props.focus.index) : undefined
  const selectedAgent = () =>
    props.focus?.kind === "agent" ? String(props.focus.index) : undefined
  const onRowFocus = (kind: "model" | "agent", index: number) => props.onFocus({ kind, index })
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
          segments={(props.metric === "cost" ? rankedCostRows() : costRows())
            .filter((row) => props.metric !== "cost" || row.amount !== null)
            .map((item) => {
              const entry = v().models()[item.row.group]
              return {
                id: String(item.row.group),
                name: entry?.name ?? "Unknown model",
                share:
                  props.metric === "cost" ? costShare(item) : v().share(item.row, v().modelSum()),
                color: entry?.color ?? "var(--faint)",
              }
            })}
          selected={selectedModel()}
          dimOthers={props.focus?.kind === "model"}
          onSelect={(id) => onRowFocus("model", Number(id))}
        />
        <table class="tu-rows tu-cost-tables" aria-label="By model">
          <RowColgroup />
          <thead>
            <tr>
              <th>Model</th>
              <MeasureHeads />
              <th class="tu-num">
                <span class="tu-cost-head">
                  Cost
                  <Show when={props.pricingEnabled}>
                    <CostInfo
                      scope="column"
                      enabled={props.pricingEnabled === true}
                      status={props.pricingStatus}
                      recorded={v().modelSum().cost}
                      pricing={costInfoPricing()}
                    />
                  </Show>
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.metric === "cost" ? rankedCostRows() : costRows()}>
              {(item) => {
                const t = () => item.row
                const entry = () => v().models()[t().group]
                const on = () => props.focus?.kind === "model" && props.focus.index === t().group
                const share = () =>
                  props.metric === "cost" ? costShare(item) : v().share(t(), v().modelSum())
                return (
                  <tr
                    style={{ "--c": entry()?.color }}
                    data-selected={on() || undefined}
                    data-dim={(props.focus?.kind === "model" && !on()) || undefined}
                  >
                    <td>
                      <button
                        type="button"
                        aria-pressed={on()}
                        aria-label={`Focus ${entry()?.name}`}
                        onClick={() => onRowFocus("model", t().group)}
                      >
                        <i style={{ background: entry()?.color }} />
                        <span>{entry()?.name}</span>
                        <Show when={entry()?.sub}>
                          <small>{entry()?.sub}</small>
                        </Show>
                      </button>
                    </td>
                    <td class="tu-num">{compact(t().tokens)}</td>
                    <td>
                      <span class="tu-share-bar">
                        <i style={{ width: `${share() * 100}%`, background: entry()?.color }} />
                      </span>
                      {item.amount === null && props.metric === "cost"
                        ? "—"
                        : `${percent(share(), 1)}%`}
                    </td>
                    <td class="tu-num tu-wide">{compact(t().output)}</td>
                    <td class="tu-num tu-wide">{compact(t().cache)}</td>
                    <td class="tu-num">
                      {costCell(item, entry()?.name, props.pricingEnabled === true)}
                    </td>
                  </tr>
                )
              }}
            </For>
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td class="tu-num">{compact(v().modelSum().tokens)}</td>
              <td aria-hidden="true" />
              <td class="tu-num tu-wide">{compact(v().modelSum().output)}</td>
              <td class="tu-num tu-wide">{compact(v().modelSum().cache)}</td>
              <td class="tu-num">
                {costFooter(costRows(), costAmount(), props.pricingEnabled === true)}
              </td>
            </tr>
          </tfoot>
        </table>
      </section>
      <section class="tu-models">
        <div class="tu-section-head">
          <div class="tu-agent-head">
            <h2>
              {BY_AGENT}
              {v().dayTitle() ? ` · ${v().dayTitle()}` : ""}
            </h2>
            <Show when={props.showAgentInfo}>
              <AgentInfo />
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
          selected={selectedAgent()}
          dimOthers={props.focus?.kind === "agent"}
          onSelect={(id) => onRowFocus("agent", Number(id))}
        />
        <table class="tu-rows tu-cost-tables" aria-label="By agent">
          <RowColgroup />
          <thead>
            <tr>
              <th>Agent</th>
              <MeasureHeads />
              <th class="tu-num">{props.pricingEnabled ? "Recorded cost" : "Cost"}</th>
            </tr>
          </thead>
          <tbody>
            <For each={v().agentTable()}>
              {(t) => {
                const entry = () => v().agents()[t.group]
                const on = () => props.focus?.kind === "agent" && props.focus.index === t.group
                const share = () => v().share(t, v().agentSum())
                return (
                  <tr
                    style={{ "--c": entry()?.color }}
                    data-selected={on() || undefined}
                    data-dim={(props.focus?.kind === "agent" && !on()) || undefined}
                  >
                    <td>
                      <button
                        type="button"
                        aria-pressed={on()}
                        aria-label={`Focus ${entry()?.name}`}
                        onClick={() => onRowFocus("agent", t.group)}
                      >
                        <i class="tu-round" style={{ background: entry()?.color }} />
                        <span>{entry()?.name}</span>
                        <Show
                          when={
                            entry()?.sub && (props.showAgentInfo || v().dayTitle() === undefined)
                          }
                        >
                          <small>{entry()?.sub}</small>
                        </Show>
                      </button>
                    </td>
                    <td class="tu-num">{compact(t.tokens)}</td>
                    <td>
                      <span class="tu-share-bar">
                        <i style={{ width: `${share() * 100}%`, background: entry()?.color }} />
                      </span>
                      {`${percent(share(), 1)}%`}
                    </td>
                    <td class="tu-num tu-wide">{compact(t.output)}</td>
                    <td class="tu-num tu-wide">{compact(t.cache)}</td>
                    <td class="tu-num">{usd(t.cost)}</td>
                  </tr>
                )
              }}
            </For>
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td class="tu-num">{compact(v().agentSum().tokens)}</td>
              <td aria-hidden="true" />
              <td class="tu-num tu-wide">{compact(v().agentSum().output)}</td>
              <td class="tu-num tu-wide">{compact(v().agentSum().cache)}</td>
              <td class="tu-num">{usd(v().agentSum().cost)}</td>
            </tr>
          </tfoot>
        </table>
      </section>
    </>
  )
}

function costCell(item: ModelCostRow, name: string | undefined, pricingEnabled: boolean) {
  const excluded = item.unpriced + item.unknownRoute > 0
  const partial = item.priced > 0 && excluded
  const hasEstimate = item.priced > 0
  const status = partial
    ? "Partial"
    : item.amount === null
      ? item.unpriced > 0 && item.unknownRoute > 0
        ? "Unpriced · unknown route"
        : item.unpriced > 0
          ? "Unpriced"
          : item.unknownRoute > 0
            ? "Unknown route"
            : ""
      : excluded
        ? "Recorded only"
        : ""
  const amount = item.amount === null ? "—" : money(item.amount)
  if (!pricingEnabled || (!hasEstimate && !excluded)) {
    return amount
  }
  return (
    <details
      class="tu-model-price"
      onFocusOut={(event) => {
        const next = event.relatedTarget
        if (!(isNode(next) && event.currentTarget.contains(next))) {
          event.currentTarget.open = false
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation()
          event.currentTarget.open = false
          event.currentTarget.querySelector("summary")?.focus()
        }
      }}
    >
      <summary
        aria-label={`${name ?? "Model"}, ${amount}. Recorded ${money(item.row.cost)}. ${
          hasEstimate
            ? `Estimated API price ${money(item.estimate)}, not a charge.`
            : "Estimate unavailable."
        } ${status}. Cost breakdown.`}
      >
        <span>
          {amount}
          {hasEstimate ? <sup aria-hidden="true">*</sup> : null}
        </span>
        <Show when={status}>
          <small>{status}</small>
        </Show>
      </summary>
      <div class="tu-model-price-detail">
        <strong>{name ?? "Model"}</strong>
        <span>
          Recorded cost <b>{money(item.row.cost)}</b>
        </span>
        <span>
          Est. API price <b>{hasEstimate ? money(item.estimate) : "Unavailable"}</b>
        </span>
        <Show when={excluded}>
          <span>
            Verified subscription: {item.priced} priced, {item.unpriced} unpriced.
            <Show when={item.unknownRoute > 0}> Unknown route: {item.unknownRoute}.</Show> API
            estimates are not charges.
          </span>
        </Show>
        <Show when={!excluded && hasEstimate}>
          <span>Only verified subscription usage with usable rates is included.</span>
        </Show>
      </div>
    </details>
  )
}

function money(amount: number) {
  return amount > 0 && amount < 0.01 ? "< $0.01" : usd(amount)
}

function costFooter(rows: Array<ModelCostRow>, total: number | null, pricingEnabled: boolean) {
  const hasEstimate = pricingEnabled && rows.some((row) => row.priced > 0)
  const partial = pricingEnabled && rows.some((row) => row.unpriced + row.unknownRoute > 0)
  return (
    <span class="tu-cost-footer">
      <span>
        {total === null ? "—" : money(total)}
        {hasEstimate ? <sup aria-label="includes estimates">*</sup> : null}
      </span>
      <Show when={partial && hasEstimate}>
        <small>Partial</small>
      </Show>
    </span>
  )
}

/** The six column widths shared by the By model and By agent tables. */
function RowColgroup() {
  return (
    <colgroup>
      <col class="tu-col-name" />
      <col class="tu-col-tokens" />
      <col class="tu-col-share" />
      <col class="tu-col-wide" />
      <col class="tu-col-wide" />
      <col class="tu-col-cost" />
    </colgroup>
  )
}

/** The Tokens, Share, Output and Cache headers shared by the By model and By agent tables. */
function MeasureHeads() {
  return (
    <>
      <th class="tu-num">Tokens</th>
      <th>Share</th>
      <th class="tu-num tu-wide">Output</th>
      <th class="tu-num tu-wide">Cache</th>
    </>
  )
}
