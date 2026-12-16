import { createEffect, onCleanup, untrack } from "solid-js"

export type ScheduleOptions = {
  /** While this returns false, nothing is loaded and timers stop. Defaults to always visible. */
  visible?: () => boolean
  refreshMs?: number
  /** Reading this inside the effect makes a change refresh at once, as well as the timer. */
  refreshOn?: () => unknown
}

/**
 * Runs `refresh` while visible: at once, every `refreshMs`, and whenever `refreshOn` changes.
 * `stop` runs when visibility ends and on unmount, so a load in flight is dropped.
 */
export function createSchedule(options: ScheduleOptions, refresh: () => void, stop: () => void) {
  createEffect(() => {
    options.refreshOn?.()
    if (options.visible && !options.visible()) {
      return stop()
    }
    untrack(refresh)
    if (options.refreshMs) {
      const timer = setInterval(() => untrack(refresh), options.refreshMs)
      onCleanup(() => clearInterval(timer))
    }
  })
  onCleanup(stop)
}
