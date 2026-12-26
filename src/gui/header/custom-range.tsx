import { createSignal, For, Show } from "solid-js"
import type { CustomPeriod } from "../../model/period.ts"
import { customRangeProblem } from "../../model/range.ts"
import { MAX_WINDOW_MS } from "../../shared/time.ts"
import { localTimeAt, localTimeChoices } from "../../model/zone.ts"
import type { LocalTimeChoice } from "../../model/zone.ts"

type CustomEndpointDraft = { date: string; instant: number | null }
export type CustomRangeDraft = { start: CustomEndpointDraft; end: CustomEndpointDraft }

const weekdays = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
const dateNumber = (date: string) => {
  const [year, month, day] = date.split("-").map(Number)
  return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)
}
const dateText = (at: number) => new Date(at).toISOString().slice(0, 10)
const isCompleteDate = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) && dateText(dateNumber(date)) === date
const monthText = (date: string) =>
  new Date(dateNumber(date)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
const monthStart = (date: string) => `${date.slice(0, 7)}-01`
const adjacentMonthStart = (date: string, offset: -1 | 1) => {
  const next = new Date(dateNumber(date))
  next.setUTCDate(1)
  next.setUTCMonth(next.getUTCMonth() + offset)
  return dateText(next.getTime())
}
const weekdayIndex = (date: string) => (new Date(dateNumber(date)).getUTCDay() + 6) % 7
const monthDays = (date: string) => {
  const first = dateNumber(monthStart(date))
  const count = new Date(
    Date.UTC(new Date(first).getUTCFullYear(), new Date(first).getUTCMonth() + 1, 0),
  ).getUTCDate()
  const skip = weekdayIndex(monthStart(date))
  return Array.from({ length: Math.ceil((count + skip) / 7) * 7 }, (_, index) =>
    dateText(first + (index - skip) * 86_400_000),
  )
}

function endpointAt(instant: number, zone: string): CustomEndpointDraft {
  return { date: localTimeAt(instant, zone).date, instant }
}

function endpointChoices(endpoint: CustomEndpointDraft, zone: string): Array<LocalTimeChoice> {
  const choices = localTimeChoices(endpoint.date, zone)
  if (endpoint.instant !== null && choices.every((choice) => choice.instant !== endpoint.instant)) {
    const current = localTimeAt(endpoint.instant, zone)
    choices.push({ ...current, label: `${current.time} · current` })
    choices.sort((a, b) => a.instant - b.instant)
  }
  return choices
}

function changeDate(
  endpoint: CustomEndpointDraft,
  date: string,
  zone: string,
): CustomEndpointDraft {
  if (endpoint.instant === null) {
    return { date, instant: null }
  }
  const previous = localTimeAt(endpoint.instant, zone)
  const candidates = localTimeChoices(date, zone).filter((choice) => choice.time === previous.time)
  const exact = candidates.find((choice) => choice.offset === previous.offset)
  if (exact) {
    return { date, instant: exact.instant }
  }
  return { date, instant: candidates.length === 1 ? (candidates[0]?.instant ?? null) : null }
}

export function CustomRangeEditor(props: {
  start: number
  end: number
  now: () => number
  onApply: (range: CustomPeriod) => void
  onCancel: () => void
  onPresets: () => void
  draft?: CustomRangeDraft
  onDraftChange: (draft: CustomRangeDraft) => void
}) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const initial = props.draft ?? {
    start: endpointAt(props.start, zone),
    end: endpointAt(props.end, zone),
  }
  const [start, setStart] = createSignal(initial.start)
  const [end, setEnd] = createSignal(initial.end)
  const currentDate = () => localTimeAt(props.now(), zone).date
  const [cursor, setCursor] = createSignal(
    initial.start.date <= currentDate() ? initial.start.date : currentDate(),
  )
  const [pickingEnd, setPickingEnd] = createSignal(false)
  let calendar: HTMLDivElement | undefined
  const problem = () => customRangeProblem(start().instant, end().instant, props.now())
  const lower = () => (start().date <= end().date ? start().date : end().date)
  const upper = () => (start().date <= end().date ? end().date : start().date)
  const endsBeforeNow = () => {
    const to = end().instant
    return to !== null && to - 1 <= props.now()
  }
  const overLimit = () => {
    const from = start().instant
    const to = end().instant
    return from !== null && to !== null && to - from > MAX_WINDOW_MS
  }
  const updateStart = (next: CustomEndpointDraft) => {
    setStart(next)
    props.onDraftChange({ start: next, end: end() })
  }
  const updateEnd = (next: CustomEndpointDraft) => {
    setEnd(next)
    props.onDraftChange({ start: start(), end: next })
  }
  const summaryFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "shortOffset",
  })
  const yearFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    year: "numeric",
  })
  const format = (instant: number, includeYear: boolean) =>
    `${summaryFormatter.format(instant)}${includeYear ? ` ${yearFormatter.format(instant)}` : ""}`
  const summary = () => {
    const from = start().instant
    const to = end().instant
    if (from === null || to === null) {
      return "Choose a start and end time."
    }
    const includeYear = yearFormatter.format(from) !== yearFormatter.format(to)
    const minutes = Math.round((to - from) / 60_000)
    const duration =
      minutes < 1
        ? "<1m"
        : minutes % 60 === 0
          ? `${minutes / 60}h`
          : minutes > 60
            ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
            : `${minutes}m`
    return (
      `${format(from, includeYear)} → ${format(to, includeYear)} · ${duration} · ` +
      `${zone} · End excluded`
    )
  }

  const endpoint = (
    edge: "start" | "end",
    read: () => CustomEndpointDraft,
    set: (next: CustomEndpointDraft) => void,
  ) => {
    const id = `tu-range-${edge}`
    const value = () => read()
    const choices = () => endpointChoices(value(), zone)
    return (
      <label class="tu-range-endpoint" for={`${id}-date`}>
        <strong>{edge === "start" ? "Start" : "End"}</strong>
        <input
          id={`${id}-date`}
          type="date"
          value={value().date}
          max={currentDate()}
          aria-describedby="tu-range-status"
          aria-invalid={value().instant === null || undefined}
          onInput={(event) => {
            const date = event.currentTarget.value
            set(changeDate(value(), date, zone))
            if (isCompleteDate(date)) {
              setCursor(date)
            }
            setPickingEnd(false)
          }}
        />
        <select
          aria-label={`${edge === "start" ? "Start" : "End"} time, ${zone}, 24-hour`}
          value={value().instant === null ? "" : String(value().instant)}
          aria-describedby="tu-range-status"
          aria-invalid={value().instant === null || undefined}
          onChange={(event) => {
            const instant = event.currentTarget.value
            set({ ...value(), instant: instant ? Number(instant) : null })
          }}
        >
          <option value="">Choose time</option>
          <For each={choices()}>
            {(choice) => <option value={choice.instant}>{choice.label}</option>}
          </For>
        </select>
      </label>
    )
  }

  const chooseDate = (date: string) => {
    setCursor(date)
    if (!pickingEnd() || date < start().date) {
      updateStart(changeDate(start(), date, zone))
      updateEnd(changeDate(end(), date, zone))
      setPickingEnd(true)
    } else {
      updateEnd(changeDate(end(), date, zone))
      setPickingEnd(false)
    }
  }
  const moveCalendar = (event: KeyboardEvent, date: string) => {
    const keyMoves: Record<string, number> = {
      ArrowLeft: -86_400_000,
      ArrowRight: 86_400_000,
      ArrowUp: -7 * 86_400_000,
      ArrowDown: 7 * 86_400_000,
    }
    let next: string | undefined
    if (event.key in keyMoves) {
      next = dateText(dateNumber(date) + (keyMoves[event.key] ?? 0))
    } else if (event.key === "Home") {
      next = dateText(dateNumber(date) - weekdayIndex(date) * 86_400_000)
    } else if (event.key === "End") {
      next = dateText(dateNumber(date) + (6 - weekdayIndex(date)) * 86_400_000)
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      const d = new Date(dateNumber(date))
      const day = d.getUTCDate()
      d.setUTCDate(1)
      d.setUTCMonth(d.getUTCMonth() + (event.key === "PageUp" ? -1 : 1))
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
      next = dateText(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), Math.min(day, last)))
    }
    if (!next) {
      return
    }
    if (next > currentDate()) {
      next = currentDate()
    }
    event.preventDefault()
    setCursor(next)
    queueMicrotask(() => calendar?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus())
  }
  const selectDate = (date: string) => {
    chooseDate(date)
    queueMicrotask(() => calendar?.querySelector<HTMLElement>(`[data-date="${date}"]`)?.focus())
  }
  const moveStartToLimit = () => {
    const endInstant = end().instant
    if (endInstant === null || endInstant - 1 > props.now()) {
      return
    }
    const instant = endInstant - MAX_WINDOW_MS
    updateStart({ date: localTimeAt(instant, zone).date, instant })
    document.getElementById("tu-range-start-date")?.focus()
  }

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    const issue = problem()
    const from = start().instant
    const to = end().instant
    if (issue || from === null || to === null) {
      return
    }
    props.onApply({
      basis: "custom",
      span: "custom",
      offset: 0,
      start: from,
      end: to,
    })
  }

  return (
    <div class="tu-float tu-pp-custom-panel" role="dialog" aria-label="Custom range">
      <form onSubmit={submit} novalidate>
        <header class="tu-pp-custom-head">
          <button type="button" class="tu-pp-presets" onClick={props.onPresets}>
            ‹ Presets
          </button>
          <strong>Custom range</strong>
          <span>{zone} · 24-hour</span>
        </header>
        <div class="tu-pp-custom-body">
          <div class="tu-pp-calendar" ref={calendar}>
            <header>
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setCursor(adjacentMonthStart(cursor(), -1))}
              >
                ‹
              </button>
              <strong aria-live="polite">{monthText(cursor())}</strong>
              <button
                type="button"
                aria-label="Next month"
                disabled={monthStart(cursor()) >= monthStart(currentDate())}
                onClick={() => setCursor(adjacentMonthStart(cursor(), 1))}
              >
                ›
              </button>
            </header>
            <div class="tu-pp-calendar-days" role="group" aria-label="Choose start and end dates">
              <For each={weekdays}>{(day) => <span>{day}</span>}</For>
              <For each={monthDays(cursor())}>
                {(date) => {
                  const inRange = () => date >= lower() && date <= upper()
                  const edge = () => date === start().date || date === end().date
                  const month = () => date.slice(0, 7) === cursor().slice(0, 7)
                  const current = () => date === currentDate()
                  return (
                    <button
                      type="button"
                      data-date={date}
                      data-out={!month() || undefined}
                      data-edge={edge() || undefined}
                      aria-pressed={inRange()}
                      aria-current={current() ? "date" : undefined}
                      aria-label={new Date(dateNumber(date)).toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                        timeZone: "UTC",
                      })}
                      tabIndex={date === cursor() ? 0 : -1}
                      disabled={date > currentDate()}
                      onClick={() => selectDate(date)}
                      onKeyDown={(event) => moveCalendar(event, date)}
                    >
                      {Number(date.slice(-2))}
                    </button>
                  )
                }}
              </For>
            </div>
            <div class="tu-pp-calendar-hint" role="status">
              {pickingEnd() ? "Choose an end date." : "Choose a start, then an end date."}
            </div>
          </div>
          <div class="tu-pp-custom-fields">
            {endpoint("start", start, updateStart)}
            {endpoint("end", end, updateEnd)}
          </div>
        </div>
        <div
          id="tu-range-status"
          class="tu-pp-custom-status"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          <Show when={overLimit() && endsBeforeNow()}>
            <button type="button" class="tu-pp-move-start" onClick={moveStartToLimit}>
              Move start to 30 days before end
            </button>
          </Show>
          <Show when={problem()} fallback={<span>{summary()}</span>}>
            {(message) => <span class="tu-pp-custom-error">{message()}</span>}
          </Show>
        </div>
        <footer class="tu-pp-custom-actions">
          <button type="button" class="tu-link" onClick={props.onCancel}>
            Cancel
          </button>
          <button type="submit" class="tu-pp-apply" disabled={!!problem()}>
            Apply
          </button>
        </footer>
      </form>
    </div>
  )
}
