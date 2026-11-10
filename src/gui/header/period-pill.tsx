import { createSignal, onCleanup, Show } from "solid-js"
import {
  canStepBack,
  canStepForward,
  type Period,
  periodLabel,
  stepPeriod,
} from "../../model/period.ts"
import { PeriodMenu } from "./period-menu.tsx"

const Caret = () => (
  <svg class="tu-pp-caret" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
    <path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4" />
  </svg>
)

const Arrow = (props: { dir: -1 | 1; off: boolean; onClick: () => void }) => (
  <button
    type="button"
    class="tu-pp-arrow"
    aria-label={props.dir < 0 ? "Previous period" : "Next period"}
    disabled={props.off}
    onClick={props.onClick}
  >
    {props.dir < 0 ? "‹" : "›"}
  </button>
)

/**
 * The period pill: "Last 7 days · 20 – 26 Nov ▾" opens one menu of rolling and calendar periods.
 * ‹ › sit outside it and step calendar periods; rolling ranges end now, so they are disabled.
 */
export function PeriodPill(props: { period: Period; now: number; onChange: (p: Period) => void }) {
  const [open, setOpen] = createSignal(false)
  let root: HTMLDivElement | undefined
  let trigger: HTMLButtonElement | undefined
  const close = (refocus = false) => {
    setOpen(false)
    if (refocus) trigger?.focus()
  }
  const away = (e: Event) => root && !root.contains(e.target as Node) && close()
  const key = (e: KeyboardEvent) => e.key === "Escape" && open() && close(true)
  document.addEventListener("pointerdown", away)
  document.addEventListener("keydown", key)
  onCleanup(() => {
    document.removeEventListener("pointerdown", away)
    document.removeEventListener("keydown", key)
  })
  const toggle = () => {
    setOpen(!open())
    if (open()) queueMicrotask(() => root?.querySelector<HTMLElement>("[data-pick]")?.focus())
  }
  const step = (dir: -1 | 1) => props.onChange(stepPeriod(props.period, dir))
  return (
    <div class="tu-pp">
      <Arrow dir={-1} off={!canStepBack(props.period)} onClick={() => step(-1)} />
      <div class="tu-pp-menu" ref={root}>
        <button
          type="button"
          class="tu-pp-trigger"
          aria-haspopup="menu"
          aria-expanded={open()}
          onClick={toggle}
        >
          <span>
            {periodLabel(props.period, props.now).name}
            <span class="tu-pp-dates"> · {periodLabel(props.period, props.now).dates}</span>
          </span>
          <Caret />
        </button>
        <Show when={open()}>
          <PeriodMenu
            period={props.period}
            now={props.now}
            onPick={(p) => {
              props.onChange(p)
              close(true)
            }}
          />
        </Show>
      </div>
      <Arrow dir={1} off={!canStepForward(props.period)} onClick={() => step(1)} />
    </div>
  )
}
