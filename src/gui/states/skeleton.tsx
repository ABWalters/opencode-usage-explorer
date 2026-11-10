import { createSignal, For, type JSX, onCleanup } from "solid-js"
import type { Metric } from "../../types.ts"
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
export function ScrambleDigits(props: { metric: Metric }) {
  const [value, setValue] = createSignal(scramble(props.metric))
  if (!still()) {
    const timer = setInterval(() => setValue(scramble(props.metric)), 85)
    onCleanup(() => clearInterval(timer))
  }
  return <PixelDigits value={value()} label="Loading" />
}

/** A grid of cells lighting up in a diagonal wave, the heatmap's own shape. The one placeholder every view uses. */
export function RippleGrid(props: { cols: number; rows: number; label: string; class?: string }) {
  const cells = () => Array.from({ length: props.cols * props.rows }, (_, k) => k)
  return (
    <div
      class={props.class ?? "tu-ripple"}
      role="status"
      aria-label={props.label}
      style={{ "--cols": props.cols, "--rows": props.rows } as JSX.CSSProperties}
    >
      <For each={cells()}>
        {(k) => (
          <i
            class="tu-cell"
            data-ripple
            style={
              { "--c": Math.floor(k / props.rows), "--r": k % props.rows } as JSX.CSSProperties
            }
          />
        )}
      </For>
    </div>
  )
}

/** Weeks the real heatmap draws, so the placeholder is the same size. */
export const heatWeeks = (narrow: boolean) => (narrow ? 16 : 46)

/**
 * The Totals loading state: the hero as scrambling pixels and the heatmap as a rippling grid, nothing else.
 * Invisible spacers keep the real layout's heights, so the content doesn't jump when it arrives.
 */
export function TotalsSkeleton(props: { metric: Metric; narrow: boolean }) {
  return (
    <div class="tu-skeleton-totals">
      <section class="tu-hero">
        <ScrambleDigits metric={props.metric} />
        <i class="sk-ghost sk-period" aria-hidden="true" />
        <i class="sk-ghost sk-caption" aria-hidden="true" />
      </section>
      <section class="tu-heat" style={{ "--cols": heatWeeks(props.narrow) } as JSX.CSSProperties}>
        <div class="tu-heat-months sk-ghost" aria-hidden="true">
          &nbsp;
        </div>
        <div class="tu-heat-body">
          <div class="tu-heat-days sk-ghost" aria-hidden="true" />
          <RippleGrid
            class="tu-heat-grid"
            cols={heatWeeks(props.narrow)}
            rows={7}
            label="Loading usage"
          />
        </div>
      </section>
    </div>
  )
}
