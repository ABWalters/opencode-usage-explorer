import { createSignal } from "solid-js"
import { DEFAULT_PERIOD } from "../../model/period.ts"
import type { Period } from "../../model/period.ts"
import type { Metric } from "../../model/unit.ts"
import { observeWidth } from "./resize.ts"

export type View = "totals" | "sessions"

/** Narrow means the wrapper is at most this wide (CSS `@container` uses the same number). */
const NARROW_PX = 640
/** Columns of the loading ripple: 16 in a narrow panel, 46 in a wide one. */
export const rippleCols = (narrow: boolean) => (narrow ? 16 : 46)
/**
 * How many items a short view shows first: a list's rows before "+ N more", and the sessions grid
 * in a narrow panel. The rest is one click away, or left out.
 */
export const TOP_ROWS = 8

export type Ui = ReturnType<typeof createUi>

/** What the user has picked, plus the hovered bar and the measured width. */
export function createUi(initialView?: View) {
  const [width, setWidth] = createSignal(900)
  const [view, setView] = createSignal<View>(initialView ?? "totals")
  const [period, setPeriod] = createSignal<Period>(DEFAULT_PERIOD)
  const [metric, setMetric] = createSignal<Metric>("tokens")
  const [model, setModel] = createSignal<number | null>(null)
  const [hover, setHover] = createSignal<number | null>(null)
  /** Changing the range resets the hovered bar. */
  const resetHover =
    <T>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setHover(null)
    }
  return {
    view,
    setView,
    period,
    setPeriod: resetHover(setPeriod),
    span: () => period().span,
    metric,
    setMetric,
    model,
    setModel,
    hover,
    setHover,
    narrow: () => width() <= NARROW_PX,
    observe: (el: Element) => observeWidth(el, setWidth),
  }
}
