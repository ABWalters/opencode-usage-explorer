import { createSignal, For, onCleanup } from "solid-js"
import { periodDates } from "../../model/period.ts"
import type { Period } from "../../model/period.ts"
import { rangeFor } from "../../model/range.ts"
import type { Metric } from "../../model/unit.ts"
import { countingText } from "../copy/group.ts"
import { unitToggle } from "../copy/unit.ts"
import { TokenStack } from "../ui/token-stack.tsx"
import { PixelDigits } from "./pixel-digits.tsx"

const still = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
const digit = () => String(Math.floor(Math.random() * 10))
/** Random digits in the shape of the real hero: `$123` for cost, `123M` for tokens. */
const scramble = (metric: Metric) => {
  const n = digit() + digit() + digit()
  return metric === "cost" ? `$${n}` : `${n}M`
}

/** The hero total as pixels that keep changing, like a departure board, until the real number arrives. */
function ScrambleDigits(props: { metric: Metric }) {
  const [value, setValue] = createSignal(scramble(props.metric))
  if (!still()) {
    const timer = setInterval(() => setValue(scramble(props.metric)), 85)
    onCleanup(() => clearInterval(timer))
  }
  return <PixelDigits value={value()} label="Loading" />
}

/**
 * The first Totals load: the hero as scrambling pixels, then the chart as an empty axis with the
 * token stack playing, and no table. Invisible spacers keep the real layout's heights, so the
 * content doesn't jump when it arrives.
 */
export function TotalsSkeleton(props: { metric: Metric; period: Period; now: number }) {
  const range = () =>
    rangeFor(props.period.basis, props.period.span, props.now, props.period.offset)
  const step = () => Math.ceil(range().buckets.length / 16)
  return (
    <div class="tu-skeleton-totals">
      <section class="tu-hero">
        <ScrambleDigits metric={props.metric} />
        <i class="sk-ghost sk-period" aria-hidden="true" />
        <i class="sk-ghost sk-caption" aria-hidden="true" />
      </section>
      <section class="tu-chart" data-loading>
        <div class="tu-section-head">
          <h2>
            {unitToggle(props.metric).label} per {range().bar}
          </h2>
        </div>
        <div class="tu-readout">
          <span class="tu-readout-title">{countingText(periodDates(props.period, props.now))}</span>
        </div>
        <div class="tu-plot" style={{ "--n": range().buckets.length }}>
          <div class="tu-axis">
            <span />
            <span />
            <span>0</span>
          </div>
          <div class="tu-area">
            <div class="tu-grid" aria-hidden="true" />
            <TokenStack columns={range().buckets.length} label="Loading usage" />
            <div class="tu-bars" />
            <div class="tu-xlabels" style={{ "--n": range().buckets.length }}>
              <For each={range().buckets}>
                {(b, i) => (
                  <span data-shown={(range().buckets.length - 1 - i()) % step() === 0 || undefined}>
                    {b.label}
                  </span>
                )}
              </For>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
