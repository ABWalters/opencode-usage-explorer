import { createSignal, For, Show } from "solid-js"
import { format } from "../../model/format.ts"
import { shortDate } from "../../model/dates.ts"
import { fieldBoxes, REST_ID } from "../../model/session-map.ts"
import type { Box, MapSource } from "../../model/session-map.ts"
import type { Metric } from "../../model/unit.ts"
import { modelColor } from "../ui/model-color.ts"
import { OTHER_SESSIONS } from "../copy/session-map.ts"
import { observeWidth } from "../state/resize.ts"

/** The field is full width and short: its height follows the width within these bounds. */
const HEIGHT_RATIO = 0.46
const HEIGHT_MIN = 200
const HEIGHT_MAX = 360
/** Until the field is measured, lay it out at a typical width. */
const START_WIDTH = 480

/**
 * The block map of the largest sessions, sized by the metric. The blocks are the plugin's own
 * packed rows; a selected day re-lays them by what each used that day. A click opens the session.
 */
export function SessionMap(props: {
  source: MapSource
  /** The note under the map, given how many sessions the layout drew. */
  note: (drawn: number) => string
  metric: Metric
  selected?: string
  /** The sessions a hovered day lights; the others fade. Undefined when nothing is hovered. */
  lit?: Set<string>
  onPick: (id: string) => void
}) {
  const [width, setWidth] = createSignal(START_WIDTH)
  const height = () =>
    Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, Math.round(width() * HEIGHT_RATIO)))
  const boxes = () => fieldBoxes(props.source, width(), height())
  const drawn = () => boxes().filter((b) => !b.rest).length
  return (
    <section class="tu-map">
      <p class="tu-field-note tu-dim">
        <span class="tu-field-note-text">{props.note(drawn())}</span>
      </p>
      <div
        class="tu-field"
        ref={(el) => observeWidth(el, setWidth)}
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
              lit={props.lit?.has(b.id)}
              dim={!!props.lit && !props.lit.has(b.id) && b.id !== REST_ID}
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
  lit?: boolean
  dim: boolean
  onPick: (id: string) => void
}) {
  const b = props.box
  const fit = Math.min(b.width, b.height)
  const rest = b.rest
  const name = () => (rest ? OTHER_SESSIONS : b.title)
  const value = () => format(b.value, props.metric)
  return (
    <button
      type="button"
      class="tu-block"
      classList={{ "tu-block-rest": rest }}
      data-selected={props.selected || undefined}
      data-lit={props.lit || undefined}
      data-dim={props.dim || undefined}
      aria-pressed={rest ? undefined : props.selected}
      disabled={rest}
      title={`${name()} · ${value()}`}
      aria-label={`${name()}, ${value()}`}
      onClick={() => props.onPick(b.id)}
      style={{
        left: `${b.left}px`,
        top: `${b.top}px`,
        width: `${b.width}px`,
        height: `${b.height}px`,
        "--c": rest ? "var(--faint)" : modelColor(b.model),
      }}
    >
      <Show when={fit >= 70 && b.width >= 96}>
        <span class="tu-block-title">{name()}</span>
      </Show>
      <Show when={b.width >= 54 && b.height >= 30}>
        <strong>{value()}</strong>
      </Show>
      <Show when={fit >= 96 && !rest}>
        <span class="tu-block-date">{shortDate(b.first)}</span>
      </Show>
    </button>
  )
}
