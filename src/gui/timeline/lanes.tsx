import { For, Show } from "solid-js"
import type { JSX } from "solid-js"
import type { Lane } from "../../model/timeline.ts"
import { CHIP, LANE } from "./constants.ts"
import { laneColor, laneInitial, laneName } from "./labels.ts"
import type { ShownLane } from "./rows.ts"

type LanesProps = {
  rows: Array<ShownLane>
  /** The unit of the lane shown on the card. */
  selected: number | undefined
  activity: Array<number>
  maxBin: number
  thickness: (l: Lane) => number
  pct: (ms: number) => number
  fmt: (n: number) => string
  unit: string
  onHover: (l: Lane | null) => void
  onPick: (unit: number) => void
}

/** The root's activity strip and each subagent's bar, one row per lane on screen. */
export function Lanes(props: LanesProps) {
  return (
    <For each={props.rows}>
      {(r) => (
        <div
          class="tu-lane"
          style={{ top: `${r.row * LANE}px` }}
          data-root={r.lane.depth === 0 || undefined}
        >
          <Show when={r.lane.depth > 0} fallback={<Strip lane={r.lane} view={props} />}>
            <Bar lane={r.lane} view={props} />
          </Show>
        </div>
      )}
    </For>
  )
}

/** Pointer and keyboard wiring shared by the strip and the bars. */
const pointer = (lane: Lane, view: LanesProps) => ({
  onMouseEnter: () => view.onHover(lane),
  onFocus: () => view.onHover(lane),
  onBlur: () => view.onHover(null),
  onClick: () => view.onPick(lane.unit),
})

function Strip(props: { lane: Lane; view: LanesProps }) {
  const v = () => props.view
  const maxBin = () => v().maxBin
  return (
    <button
      type="button"
      class="tu-strip"
      aria-label={`This session's own activity, ${v().fmt(props.lane.value)} ${v().unit}`}
      {...pointer(props.lane, v())}
    >
      <For each={v().activity}>
        {(n) => <span style={{ height: `${n > 0 ? 18 + (n / maxBin()) * 82 : 0}%` }} />}
      </For>
    </button>
  )
}

function Bar(props: { lane: Lane; view: LanesProps }) {
  const v = () => props.view
  const l = () => props.lane
  const left = () => v().pct(l().ran ? (l().first as number) : l().dispatched)
  const width = () =>
    l().ran
      ? `max(${CHIP}px, ${v().pct(l().last as number) - v().pct(l().first as number)}%)`
      : `${CHIP}px`
  return (
    <button
      type="button"
      class="tu-bar"
      data-selected={v().selected === l().unit || undefined}
      data-idle={!l().ran || undefined}
      aria-label={`${laneName(l())}${l().title ? `, ${l().title}` : ""}, ${v().fmt(l().value)} ${v().unit}`}
      style={
        {
          left: `${left()}%`,
          width: width(),
          "--h": `${v().thickness(l())}px`,
          "--c": laneColor(l()),
        } as JSX.CSSProperties
      }
      {...pointer(l(), v())}
    >
      <span class="tu-chip" aria-hidden="true">
        {laneInitial(l())}
      </span>
    </button>
  )
}
