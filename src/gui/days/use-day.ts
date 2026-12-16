import { createSignal } from "solid-js"
import type { Accessor } from "solid-js"
import { activeNear, latestActive } from "../../model/days.ts"
import type { Day } from "../../model/days.ts"

/**
 * Which day of the session is on screen. Until one is picked, and again when another session
 * opens, it is the latest active day.
 */
export function createDayPicker(days: Accessor<Array<Day>>, session: Accessor<string | undefined>) {
  const [picked, setPicked] = createSignal<{ session?: string; start: number } | null>(null)
  const current = (): Day | undefined => {
    const p = picked()
    const chosen =
      p && p.session === session() ? days().find((d) => d.start === p.start) : undefined
    return chosen ?? latestActive(days())
  }
  /** The nearest active day before (-1) or after (1) the selected one. */
  const near = (dir: -1 | 1) => {
    const day = current()
    return day ? activeNear(days(), day.start, dir) : undefined
  }
  const go = (day: Day | undefined) => day && setPicked({ session: session(), start: day.start })
  return { current, near, go }
}

export type DayPicker = ReturnType<typeof createDayPicker>
