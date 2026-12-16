import { createSignal, onCleanup } from "solid-js"
import type { Metric } from "../../model/unit.ts"
import { rippleCols } from "../state/ui.ts"
import { RippleGrid } from "../ui/ripple.tsx"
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
 * The Totals loading state: the hero as scrambling pixels and a rippling grid for the sections below, nothing else.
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
      <section>
        <RippleGrid cols={rippleCols(props.narrow)} rows={7} label="Loading usage" />
      </section>
    </div>
  )
}
