import { createSignal } from "solid-js"
import { DEFAULT_GROUP } from "../../model/group.ts"
import type { GroupBy } from "../../model/group.ts"
import { DEFAULT_PERIOD } from "../../model/period.ts"
import type { Period } from "../../model/period.ts"
import type { Metric } from "../../model/unit.ts"
import type { Focus } from "../../model/model-view.ts"
import { observeWidth } from "./resize.ts"

/** Narrow means the wrapper is at most this wide (CSS `@container` uses the same number). */
const NARROW_PX = 640
/** Columns of the loading ripple: 16 in a narrow panel, 46 in a wide one. */
export const rippleCols = (narrow: boolean) => (narrow ? 16 : 46)
/**
 * How many items a short view shows first: a list's rows before "+ N more", and the sessions grid
 * in a narrow panel. The rest is one click away, or left out.
 */
export const TOP_ROWS = 8
/** The most sessions the wide list and the block map show. */
export const TOP_WIDE = 20

export type Ui = ReturnType<typeof createUi>

/**
 * What the user has picked, plus the hovered bar and the measured width. The focus is a row of the
 * Model view's tables; `day` is the picked bar's start (ms), kept across Model and Session. A
 * change of grouping, period or unit clears the focus; a change of period clears the day.
 */
export function createUi(initialGroup?: GroupBy) {
  const [width, setWidth] = createSignal(900)
  const [group, setGroup] = createSignal<GroupBy>(initialGroup ?? DEFAULT_GROUP)
  const [period, setPeriod] = createSignal<Period>(DEFAULT_PERIOD)
  const [metric, setMetric] = createSignal<Metric>("tokens")
  const [focus, setFocus] = createSignal<Focus | null>(null)
  const [day, setDay] = createSignal<number | null>(null)
  const [hover, setHover] = createSignal<number | null>(null)
  /** Picking something else resets the hovered bar and the focus. */
  const reset =
    <T>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setHover(null)
      setFocus(null)
    }
  return {
    group,
    setGroup: reset(setGroup),
    period,
    /** A new period has other bars, so the selected day goes with the focus. */
    setPeriod: (p: Period) => {
      reset(setPeriod)(p)
      setDay(null)
    },
    metric,
    setMetric: reset(setMetric),
    focus,
    setFocus,
    day,
    setDay,
    hover,
    setHover,
    narrow: () => width() <= NARROW_PX,
    observe: (el: Element) => observeWidth(el, setWidth),
  }
}
