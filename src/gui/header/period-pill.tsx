import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js"
import { canStepBack, canStepForward, periodDates, stepPeriod } from "../../model/period.ts"
import type { Period } from "../../model/period.ts"
import { rangeForPeriod } from "../../model/range.ts"
import { periodLabel } from "../copy/period.ts"
import { dismissible } from "../ui/dismiss.ts"
import { Caret } from "./glyphs.tsx"
import { PeriodMenu } from "./period-menu.tsx"
import { CustomRangeEditor } from "./custom-range.tsx"
import type { CustomRangeDraft } from "./custom-range.tsx"
import { DAY } from "../../shared/time.ts"

const MAX_WAKE_DELAY_MS = DAY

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
 * ‹ › sit outside it and step a period back, or forward again once it has stepped back.
 */
export function PeriodPill(props: {
  period: Period
  now: number
  clock?: () => number
  onChange: (p: Period) => void
}) {
  const [open, setOpen] = createSignal(false)
  const [customOpen, setCustomOpen] = createSignal(false)
  const [customBounds, setCustomBounds] = createSignal<{ start: number; end: number }>()
  const [customDraft, setCustomDraft] = createSignal<CustomRangeDraft>()
  const clock = () => props.clock?.() ?? props.now
  const [clockNow, setClockNow] = createSignal(clock())
  let root: HTMLDivElement | undefined
  let trigger: HTMLButtonElement | undefined
  const label = createMemo(() => periodLabel(props.period, props.now))
  const compactName = createMemo(() => {
    const period = props.period
    if (period.basis === "duration") {
      return period.offset < 0 ? `Fixed · ${period.hours}h` : `Last ${period.hours}h · ends now`
    }
    if (period.basis === "custom") {
      const minutes = Math.round((period.end - period.start) / 60_000)
      const length =
        minutes < 1
          ? "<1m"
          : minutes % 60 === 0
            ? `${minutes / 60}h`
            : minutes > 60
              ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
              : `${minutes}m`
      return `Fixed · ${length}`
    }
    return label().name
  })
  const readout = createMemo(() => {
    const period = props.period
    const dates = periodDates(period, clockNow())
    return period.basis === "custom"
      ? dates
      : `${dates} · ${Intl.DateTimeFormat().resolvedOptions().timeZone}`
  })
  const refreshClock = () => setClockNow(clock())

  createEffect(() => {
    const period = props.period
    const now = clock()
    setClockNow(now)
    if (period.basis !== "custom") {
      return
    }
    const nextAt = period.end + (period.end - period.start)
    if (nextAt <= now) {
      return
    }
    let timer: number
    const wake = () => {
      const current = clock()
      setClockNow(current)
      if (current < nextAt) {
        timer = window.setTimeout(wake, Math.min(nextAt - current, MAX_WAKE_DELAY_MS))
      }
    }
    timer = window.setTimeout(wake, Math.min(nextAt - now, MAX_WAKE_DELAY_MS))
    onCleanup(() => window.clearTimeout(timer))
  })

  onMount(() => {
    const visibilityChanged = () => {
      if (document.visibilityState === "visible") {
        refreshClock()
      }
    }
    window.addEventListener("focus", refreshClock)
    document.addEventListener("visibilitychange", visibilityChanged)
    onCleanup(() => {
      window.removeEventListener("focus", refreshClock)
      document.removeEventListener("visibilitychange", visibilityChanged)
    })
  })
  const close = (refocus = false) => {
    setOpen(false)
    setCustomOpen(false)
    setCustomDraft(undefined)
    if (refocus) {
      trigger?.focus()
    }
  }
  dismissible(
    () => root,
    () => open() || customOpen(),
    close,
  )
  const openCustom = () => {
    const now = clock()
    const range = rangeForPeriod(props.period, now)
    const bounds =
      props.period.basis === "custom"
        ? { start: props.period.start, end: props.period.end }
        : { start: range.start, end: Math.min(range.end + 1, now + 1) }
    setCustomBounds(bounds)
    setOpen(false)
    setCustomOpen(true)
    queueMicrotask(() => root?.querySelector<HTMLInputElement>("#tu-range-start-date")?.focus())
  }
  const toggle = () => {
    setCustomOpen(false)
    setOpen(!open())
    if (open()) {
      queueMicrotask(() => {
        const selected = root?.querySelector<HTMLElement>("[data-pick]")
        const first = root?.querySelector<HTMLElement>('[role^="menuitem"]')
        ;(selected ?? first)?.focus()
      })
    }
  }
  const step = (dir: -1 | 1) => {
    const now = clock()
    setClockNow(now)
    props.onChange(stepPeriod(props.period, dir, now))
  }
  return (
    <>
      <div class="tu-pp">
        <Arrow dir={-1} off={!canStepBack(props.period)} onClick={() => step(-1)} />
        <div class="tu-pp-menu" ref={root}>
          <button
            type="button"
            class="tu-pp-trigger"
            ref={trigger}
            aria-haspopup="menu"
            aria-expanded={open()}
            onClick={toggle}
          >
            <span>
              <span class="tu-pp-name">{label().name}</span>
              <span class="tu-pp-compact">{compactName()}</span>
              <span class="tu-pp-dates"> · {label().dates}</span>
            </span>
            <Caret />
          </button>
          <Show when={open()}>
            <PeriodMenu
              period={props.period}
              now={props.now}
              onCustom={openCustom}
              onPick={(p) => {
                props.onChange(p)
                close(true)
              }}
            />
          </Show>
          <Show when={customOpen() && customBounds()}>
            {(bounds) => (
              <CustomRangeEditor
                start={bounds().start}
                end={bounds().end}
                now={clock}
                draft={customDraft()}
                onDraftChange={setCustomDraft}
                onApply={(range) => {
                  props.onChange(range)
                  close(true)
                }}
                onCancel={() => close(true)}
                onPresets={() => {
                  setCustomOpen(false)
                  setOpen(true)
                  queueMicrotask(() => {
                    const selected = root?.querySelector<HTMLElement>("[data-pick]")
                    const first = root?.querySelector<HTMLElement>('[role^="menuitem"]')
                    ;(selected ?? first)?.focus()
                  })
                }}
              />
            )}
          </Show>
        </div>
        <Arrow dir={1} off={!canStepForward(props.period, clockNow())} onClick={() => step(1)} />
      </div>
      <div class="tu-pp-readout" aria-label="Selected period details">
        {readout()}
      </div>
    </>
  )
}
