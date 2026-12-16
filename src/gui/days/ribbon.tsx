import { createEffect, For } from "solid-js"
import { dayName, shortDate, WEEKDAYS, weekday } from "../../model/dates.ts"
import { weeksOf } from "../../model/days.ts"
import type { Day } from "../../model/days.ts"
import { compact, usd } from "../../model/format.ts"
import type { Metric } from "../../model/unit.ts"
import { NO_ACTIVITY } from "../copy/activity.ts"
import type { DayPicker } from "./use-day.ts"
import { valueOf } from "../../model/unit.ts"

/** The tallest column's height, px, and the shortest a day with activity gets. */
const TALL = 76
const STUB = 4

type Props = { days: Array<Day>; pick: DayPicker; metric: Metric }

/**
 * One fixed-width column per calendar day, as tall as its usage and grouped by week. Empty days
 * are a dim stub you can still select. The ribbon sits left and never stretches; when it is
 * wider than the panel it scrolls sideways, keeping the selected day in view. The arrows step
 * between active days.
 */
export function Ribbon(props: Props) {
  let scroller: HTMLDivElement | undefined
  const max = () => Math.max(1e-12, ...props.days.map((d) => valueOf(d, props.metric)))
  const label = (d: Day) =>
    `${dayName(d.start)}, ${d.active ? (props.metric === "cost" ? usd(d.cost) : `${compact(d.tokens)} tokens`) : NO_ACTIVITY}`

  createEffect(() => {
    props.pick.current()
    const cell = scroller?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!scroller || !cell) {
      return
    }
    const room = 24
    const left = cell.offsetLeft - room
    const right = cell.offsetLeft + cell.offsetWidth + room - scroller.clientWidth
    if (left < scroller.scrollLeft) {
      scroller.scrollLeft = left
    } else if (right > scroller.scrollLeft) {
      scroller.scrollLeft = right
    }
  })

  return (
    // A fieldset brings a border and legend this strip does not want.
    <div class="tu-ribbon" role="group" aria-label="Days of the session">
      <Arrow dir={-1} pick={props.pick} />
      <div class="tu-weeks" ref={scroller}>
        <For each={weeksOf(props.days)}>
          {(week) => (
            <div class="tu-week" style={{ "--n": week.length }}>
              <span class="tu-week-label tu-dim">{shortDate((week[0] as Day).start)}</span>
              <div class="tu-dcells">
                <For each={week}>
                  {(d) => (
                    <button
                      type="button"
                      class="tu-dcell"
                      data-empty={!d.active || undefined}
                      aria-pressed={d.start === props.pick.current()?.start}
                      aria-label={label(d)}
                      title={label(d)}
                      onClick={() => props.pick.go(d)}
                    >
                      <i
                        style={{
                          height: d.active
                            ? `${STUB + (valueOf(d, props.metric) / max()) * TALL}px`
                            : undefined,
                        }}
                      />
                      <span>{WEEKDAYS[weekday(d.start)]?.charAt(0)}</span>
                    </button>
                  )}
                </For>
              </div>
            </div>
          )}
        </For>
      </div>
      <Arrow dir={1} pick={props.pick} />
    </div>
  )
}

function Arrow(props: { dir: -1 | 1; pick: DayPicker }) {
  const text = () => `${props.dir < 0 ? "Previous" : "Next"} active day`
  return (
    <button
      type="button"
      class="tu-darrow"
      aria-label={text()}
      title={text()}
      disabled={!props.pick.near(props.dir)}
      onClick={() => props.pick.go(props.pick.near(props.dir))}
    >
      {props.dir < 0 ? "‹" : "›"}
    </button>
  )
}
