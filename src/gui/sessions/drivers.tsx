import { For } from "solid-js"
import { modelColor } from "../../model/colors.ts"
import { compact, usd } from "../../model/format.ts"
import type { SessionDetail } from "../../model/session-detail.ts"

/** The split bar and the table of token types behind the session's cost. */
export function Drivers(props: { d: SessionDetail }) {
  const color = () => modelColor(props.d.model)
  const zero = () => props.d.cost <= 0
  const money2 = (n: number) => (zero() && n === 0 ? "—" : usd(n))

  return (
    <>
      <div class="tu-split" aria-hidden="true">
        <For each={props.d.drivers}>
          {(r, i) => <span style={{ flex: r.cost, opacity: 1 - i() * 0.2, background: color() }} />}
        </For>
      </div>
      <table class="tu-drivers" data-zero={zero() || undefined}>
        <thead>
          <tr>
            <th>Type</th>
            <th class="tu-num">Tokens</th>
            <th class="tu-num">Cost</th>
            <th class="tu-num">Share</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.d.drivers}>
            {(r, i) => (
              <tr>
                <td>
                  <i style={{ background: color(), opacity: 1 - i() * 0.2 }} />
                  {r.label}
                </td>
                <td class="tu-num">{compact(r.tokens)}</td>
                <td class="tu-num">{money2(r.cost)}</td>
                <td class="tu-num">
                  {zero() ? "—" : `${Math.round((r.cost / props.d.cost) * 100)}%`}
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </>
  )
}
