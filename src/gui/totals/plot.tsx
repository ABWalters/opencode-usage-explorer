import { For, type JSX } from "solid-js"
import type { BucketTotals } from "../../model/buckets.ts"
import { modelColor } from "../../model/colors.ts"
import { costTick, format } from "../../model/format.ts"
import type { Metric } from "../../types.ts"

const indexes = (n: number) => Array.from({ length: n }, (_, i) => i)

/** The stacked bars with the axis and the x labels. Hovering or focusing a bar reports its index. */
export function Plot(props: {
  bars: BucketTotals[]
  max: number
  metric: Metric
  count: number
  shown: (i: number) => boolean
  activeIndex: number
  labelStep: number
  onHover: (i: number | null) => void
}) {
  const tick = (n: number) =>
    props.metric === "cost" ? costTick(n, props.max) : format(n, props.metric)
  return (
    <div class="tu-plot" style={{ "--n": props.bars.length } as JSX.CSSProperties}>
      <div class="tu-axis">
        <span>{tick(props.max)}</span>
        <span>{tick(props.max / 2)}</span>
        <span>{tick(0)}</span>
      </div>
      <div class="tu-area">
        <div class="tu-grid" aria-hidden="true" />
        {/* biome-ignore lint/a11y/noStaticElementInteractions: bars are hover targets; markup is fixed */}
        <div class="tu-bars" onMouseLeave={() => props.onHover(null)}>
          <For each={props.bars}>
            {(b, i) => (
              <button
                type="button"
                class="tu-col"
                data-active={i() === props.activeIndex || undefined}
                aria-label={`${b.title}: ${format(b.total, props.metric)}`}
                onMouseEnter={() => props.onHover(i())}
                onFocus={() => props.onHover(i())}
              >
                <span class="tu-stack" style={{ height: `${(b.total / props.max) * 100}%` }}>
                  <For
                    each={indexes(props.count).filter(
                      (m) => props.shown(m) && (b.perModel[m] ?? 0) > 0,
                    )}
                  >
                    {(m) => (
                      <span style={{ flex: b.perModel[m] ?? 0, background: modelColor(m) }} />
                    )}
                  </For>
                </span>
              </button>
            )}
          </For>
        </div>
        <div class="tu-xlabels" style={{ "--n": props.bars.length } as JSX.CSSProperties}>
          <For each={props.bars}>
            {(b, i) => (
              <span data-shown={(props.bars.length - 1 - i()) % props.labelStep === 0 || undefined}>
                {b.label}
              </span>
            )}
          </For>
        </div>
      </div>
    </div>
  )
}
