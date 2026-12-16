import { Show } from "solid-js"
import { dayName } from "../../model/dates.ts"
import type { Day } from "../../model/days.ts"
import { noActivityOn } from "../copy/activity.ts"

type Props = {
  /** Start of the empty day, ms. */
  day: number
  before: Day | undefined
  after: Day | undefined
  onGo: (d: Day) => void
}

/** A day nothing ran on, with jumps to the nearest days that did. */
export function EmptyDay(props: Props) {
  return (
    <div class="tu-day-empty">
      <b>{noActivityOn(dayName(props.day))}</b>
      <span class="tu-dim">No messages that day.</span>
      <div class="tu-day-go">
        <Show when={props.before}>
          {(d) => (
            <button type="button" onClick={() => props.onGo(d())}>
              ‹ {dayName(d().start)}
            </button>
          )}
        </Show>
        <Show when={props.after}>
          {(d) => (
            <button type="button" onClick={() => props.onGo(d())}>
              {dayName(d().start)} ›
            </button>
          )}
        </Show>
      </div>
    </div>
  )
}
