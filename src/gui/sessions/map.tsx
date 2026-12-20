import { createSignal, For } from "solid-js"
import { format } from "../../model/format.ts"
import { shortDate } from "../../model/dates.ts"
import { fieldBoxes } from "../../model/session-map.ts"
import type { Box, MapSource } from "../../model/session-map.ts"
import type { Metric } from "../../model/unit.ts"
import { modelColor } from "../ui/model-color.ts"
import { observeWidth } from "../state/resize.ts"

/** The field is full width and short: its height follows the width within these bounds. */
const HEIGHT_RATIO = 306 / 712
const HEIGHT_MIN = 244
const HEIGHT_MAX = 306
/** Until the field is measured, lay it out at a typical width. */
const START_WIDTH = 480

/**
 * The block map of the highest-ranked sessions in the period. A click opens the session.
 */
export function SessionMap(props: {
  source: MapSource
  mapRef: (el: HTMLElement) => void
  /** The note under the map, given how many sessions the layout drew. */
  note: (drawn: number) => string
  metric: Metric
  selected?: string
  onPick: (id: string, opener: HTMLButtonElement) => void
}) {
  const [width, setWidth] = createSignal(START_WIDTH)
  const height = () =>
    Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, Math.round(width() * HEIGHT_RATIO)))
  const boxes = () => fieldBoxes(props.source, width(), height())
  const drawn = () => boxes().length
  return (
    <section class="tu-map">
      <p class="tu-field-note tu-dim">
        <span class="tu-field-note-text">{props.note(drawn())}</span>
      </p>
      <div
        class="tu-field"
        ref={(el) => {
          props.mapRef(el)
          observeWidth(el, setWidth)
        }}
        style={{ height: `${height()}px` }}
        role="group"
        aria-label="Sessions"
      >
        <For each={boxes()}>
          {(b) => (
            <Block
              box={b}
              metric={props.metric}
              selected={props.selected === b.id}
              onPick={props.onPick}
            />
          )}
        </For>
      </div>
    </section>
  )
}

/** One block: the session's title, value and start date, as the plugin's block. */
function Block(props: {
  box: Box
  metric: Metric
  selected: boolean
  onPick: (id: string, opener: HTMLButtonElement) => void
}) {
  const b = props.box
  const name = () => b.title
  const value = () => format(b.value, props.metric)
  const date = () => shortDate(b.first)
  return (
    <button
      type="button"
      class="tu-block"
      data-session-id={b.id}
      data-selected={props.selected || undefined}
      aria-pressed={props.selected}
      title={`${name()} · ${value()} · ${date()}`}
      aria-label={`${name()}, ${value()}, ${date()}`}
      onClick={(event) => props.onPick(b.id, event.currentTarget)}
      style={{
        left: `${b.left}px`,
        top: `${b.top}px`,
        width: `${b.width}px`,
        height: `${b.height}px`,
        "--c": modelColor(b.model),
      }}
    >
      <span class="tu-block-title">{name()}</span>
      <strong>{value()}</strong>
      <span class="tu-block-date">{date()}</span>
    </button>
  )
}
