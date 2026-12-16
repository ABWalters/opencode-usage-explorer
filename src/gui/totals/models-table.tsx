import { valueOf } from "../../model/unit.ts"
import { For, Show } from "solid-js"
import type { JSX } from "solid-js"
import { modelColor } from "../ui/model-color.ts"
import { compact, percent, usd } from "../../model/format.ts"
import type { Metric } from "../../model/unit.ts"
import type { TotalsModel } from "../state/totals-model.ts"

/** The per-model breakdown. Clicking a row focuses that model; the others dim. */
export function ModelsTable(props: {
  model: TotalsModel
  metric: Metric
  onFocus: (i: number | null) => void
}) {
  const models = () => props.model.models()
  const focus = () => props.model.focus()
  const selected = () => props.model.selected()
  const share = (t: { cost: number; tokens: number }) =>
    props.model.allValue() > 0 ? valueOf(t, props.metric) / props.model.allValue() : 0
  const sums = () => props.model.sums()
  return (
    <section class="tu-models" aria-label="Breakdown">
      <div class="tu-section-head">
        <div class="tu-head-left">
          <h2>By model</h2>
          <Show
            when={selected()}
            fallback={<span class="tu-dim tu-hint">Select a row to focus one model</span>}
          >
            <button type="button" class="tu-clear" onClick={() => props.onFocus(null)}>
              Clear filter
            </button>
          </Show>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Model</th>
            <th class="tu-num">Tokens</th>
            <th>Share</th>
            <th class="tu-num tu-wide">Input</th>
            <th class="tu-num tu-wide">Output</th>
            <th class="tu-num tu-wide">Cache</th>
            <th class="tu-num">Cost</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.model.table()}>
            {(t) => {
              const m = () => models()[t.model]
              return (
                <tr
                  style={{ "--c": modelColor(t.model) } as JSX.CSSProperties}
                  data-selected={focus() === t.model || undefined}
                  data-dim={(focus() !== null && focus() !== t.model) || undefined}
                >
                  <td>
                    <button
                      type="button"
                      aria-pressed={focus() === t.model}
                      aria-label={`Focus ${m()?.id}`}
                      onClick={() => props.onFocus(focus() === t.model ? null : t.model)}
                    >
                      <i style={{ background: modelColor(t.model) }} />
                      <span>{m()?.id}</span>
                      <small>{m()?.provider}</small>
                    </button>
                  </td>
                  <td class="tu-num">{compact(t.tokens)}</td>
                  <td>
                    <span class="tu-share-bar">
                      <i
                        style={{
                          width: `${share(t) * 100}%`,
                          background: modelColor(t.model),
                        }}
                      />
                    </span>
                    {String(percent(share(t), 1)).padStart(3, "\u00a0")}%
                  </td>
                  <td class="tu-num tu-wide">{compact(t.input)}</td>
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
            <td class="tu-num">{compact(sums().tokens)}</td>
            <td aria-hidden="true" />
            <td class="tu-num tu-wide">{compact(sums().input)}</td>
            <td class="tu-num tu-wide">{compact(sums().output)}</td>
            <td class="tu-num tu-wide">{compact(sums().cache)}</td>
            <td class="tu-num">{usd(sums().cost)}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  )
}
