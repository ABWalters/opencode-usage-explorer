import { For } from "solid-js"
import { modelColor } from "../ui/model-color.ts"
import { compact, percent, usd } from "../../model/format.ts"
import type { SessionDetail } from "../../model/session-detail.ts"
import { ShareStrip } from "../ui/share-strip.tsx"

const step = (index: number) => [100, 78, 56, 34][Math.min(index, 3)] ?? 34

/** The split bar and the table of token types behind the session's cost. */
export function Drivers(props: { d: SessionDetail }) {
  const color = () => modelColor(props.d.model)
  const tint = (index: number) => `color-mix(in srgb, ${color()} ${step(index)}%, var(--bg))`
  const zero = () => props.d.cost <= 0
  const money2 = (n: number) => (zero() && n === 0 ? "—" : usd(n))

  return (
    <>
      <ShareStrip
        label="Cost shares"
        segments={props.d.drivers.map((r, index) => ({
          id: r.label,
          name: r.label,
          share: zero() ? 0 : r.cost / props.d.cost,
          color: tint(index),
        }))}
      />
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
            {(r, index) => (
              <tr>
                <td>
                  <i style={{ background: tint(index()) }} />
                  {r.label}
                </td>
                <td class="tu-num">{compact(r.tokens)}</td>
                <td class="tu-num">{money2(r.cost)}</td>
                <td class="tu-num">{zero() ? "—" : `${percent(r.cost, props.d.cost)}%`}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </>
  )
}
