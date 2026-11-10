import { For } from "solid-js"
import {
  PERIOD_GROUPS,
  PERIOD_SPANS,
  type Period,
  periodLabel,
  samePeriod,
} from "../../model/period.ts"

const Check = () => (
  <svg class="tu-pp-check" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
    <path d="M2.5 6.5l2.5 2.5 4.5-5.5" fill="none" stroke="currentColor" stroke-width="1.6" />
  </svg>
)

/** Move focus between the menu's rows with the arrow keys. */
function moveFocus(e: KeyboardEvent) {
  const key = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (!key) return
  const rows = [
    ...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[role^=menuitem]"),
  ]
  const at = rows.indexOf(document.activeElement as HTMLElement)
  rows[(at + key + rows.length) % rows.length]?.focus()
  e.preventDefault()
}

/** The open menu: Rolling then Calendar, each with a day, a week and a month and their dates. */
export function PeriodMenu(props: { period: Period; now: number; onPick: (p: Period) => void }) {
  return (
    <div class="tu-pp-panel" role="menu" aria-label="Period" onKeyDown={moveFocus}>
      <For each={PERIOD_GROUPS}>
        {(group) => (
          // biome-ignore lint/a11y/useSemanticElements: a group inside role=menu, not a form fieldset
          <div role="group" aria-label={group.label}>
            <p class="tu-pp-head" aria-hidden="true">
              {group.title}
            </p>
            <For each={PERIOD_SPANS}>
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
