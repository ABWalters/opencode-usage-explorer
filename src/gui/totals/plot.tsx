import { createSignal, For, onMount, Show } from "solid-js"
import type { JSX } from "solid-js"
import type { BucketTotals } from "../../model/buckets.ts"
import { barShare, costTick, format } from "../../model/format.ts"
import type { Metric } from "../../model/unit.ts"
import type { Entry } from "../state/totals-model.ts"
import { TokenStack } from "../ui/token-stack.tsx"
import { observeWidth } from "../state/resize.ts"

const indexes = (n: number) => Array.from({ length: n }, (_, i) => i)

/**
 * The stacked bars with the axis and the x labels. Hovering or focusing a bar reports its index.
 * While `loading`, the token stack plays over the bars. A focus dims the other groups' segments.
 * `selected` marks one bar and fades the rest; a click reports it through `onPick`. `tip` draws a
 * card beside the hovered bar.
 */
export type PlotProps = {
  bars: Array<BucketTotals>
  max: number
  metric: Metric
  entries: Array<Entry>
  focus: number | null
  activeIndex: number
  labelStep: number
  loading: boolean
  onHover: (i: number | null) => void
  selected?: number | null
  onPick?: (i: number) => void
  /** Gets the bar index and the plot's width in pixels. */
  tip?: (i: number, areaWidth: number) => JSX.Element
  hover?: number | null
}

export function Plot(props: PlotProps) {
  const tick = (n: number) =>
    props.metric === "cost" ? costTick(n, props.max) : format(n, props.metric)
  const picked = () => props.selected ?? null
  const [areaWidth, setAreaWidth] = createSignal(0)
  let area: HTMLDivElement | undefined
  onMount(() => {
    if (area) {
      observeWidth(area, setAreaWidth)
    }
  })
  return (
    <div class="tu-plot" style={{ "--n": props.bars.length }}>
      <div class="tu-axis">
        <span>{tick(props.max)}</span>
        <span>{tick(props.max / 2)}</span>
        <span>{tick(0)}</span>
      </div>
      <div class="tu-area" ref={area}>
        <div class="tu-grid" aria-hidden="true" />
        <Show when={props.loading}>
          <TokenStack columns={props.bars.length} label="Loading days" />
        </Show>
        {/* Bars are hover targets; the markup is fixed. */}
        <div class="tu-bars" onMouseLeave={() => props.onHover(null)}>
          <For each={props.bars}>
            {(b, i) => (
              <button
                type="button"
                class="tu-col"
                data-active={i() === props.activeIndex || undefined}
                data-picked={picked() === i() || undefined}
                data-off={(picked() !== null && picked() !== i()) || undefined}
                aria-pressed={props.onPick ? picked() === i() : undefined}
                aria-label={`${b.title}: ${format(b.total, props.metric)}`}
                onMouseEnter={() => props.onHover(i())}
                onFocus={() => props.onHover(i())}
                onClick={() => props.onPick?.(i())}
              >
                <span class="tu-stack" style={{ height: `${barShare(b.total, props.max) * 100}%` }}>
                  <For each={indexes(props.entries.length).filter((g) => (b.parts[g] ?? 0) > 0)}>
                    {(g) => (
                      <span
                        data-dim={(props.focus !== null && props.focus !== g) || undefined}
                        style={{ flex: b.parts[g] ?? 0, background: props.entries[g]?.color }}
                      />
                    )}
                  </For>
                </span>
              </button>
            )}
          </For>
        </div>
        <Show when={props.tip && props.hover !== undefined && props.hover !== null}>
          <div class="tu-day-slot" style={{ "--i": props.hover ?? 0, "--n": props.bars.length }}>
            {props.tip?.(props.hover ?? 0, areaWidth())}
          </div>
        </Show>
        <div class="tu-xlabels" style={{ "--n": props.bars.length }}>
          <For each={props.bars}>
            {(b, i) => (
              <span
                data-shown={(props.bars.length - 1 - i()) % props.labelStep === 0 || undefined}
                data-picked={picked() === i() || undefined}
              >
                {b.label}
              </span>
            )}
          </For>
        </div>
      </div>
    </div>
  )
}
