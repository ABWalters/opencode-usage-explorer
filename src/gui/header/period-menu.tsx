import { For } from "solid-js"
import { periodSpans, samePeriod } from "../../model/period.ts"
import type { Period } from "../../model/period.ts"
import { PERIOD_GROUPS, periodLabel } from "../copy/period.ts"
import { Check } from "./glyphs.tsx"

/** Move focus between the menu's rows with the arrow keys. */
function moveFocus(e: KeyboardEvent & { currentTarget: HTMLElement }) {
  const key = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (!key) {
    return
  }
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]")]
  const at = rows.findIndex((row) => row.matches(":focus"))
  rows[(at + key + rows.length) % rows.length]?.focus()
  e.preventDefault()
}

/** The open menu: Rolling (a day, a week, 30 days) then Calendar (a day, a week), with their dates. */
export function PeriodMenu(props: { period: Period; now: number; onPick: (p: Period) => void }) {
  return (
    <div class="tu-float tu-pp-panel" role="menu" aria-label="Period" onKeyDown={moveFocus}>
      <For each={PERIOD_GROUPS}>
        {(group) => (
          // A group inside role=menu, not a form fieldset.
          <div role="group" aria-label={group.label}>
            <p class="tu-pp-head" aria-hidden="true">
              {group.title}
            </p>
            <For each={periodSpans(group.basis)}>
              {(span) => {
                const next: Period = { basis: group.basis, span, offset: 0 }
                const label = () => periodLabel(next, props.now)
                const on = () => samePeriod(props.period, next)
                return (
                  <button
                    type="button"
                    class="tu-pp-row"
                    role="menuitemradio"
                    aria-checked={on()}
                    data-pick={on() ? "" : undefined}
                    onClick={() => props.onPick(next)}
                  >
                    <span class="tu-pp-mark">{on() ? <Check /> : null}</span>
                    <span>{label().name}</span>
                    <span class="tu-dim">{label().dates}</span>
                  </button>
                )
              }}
            </For>
          </div>
        )}
      </For>
    </div>
  )
}
