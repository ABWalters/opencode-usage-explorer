import { For, Show } from "solid-js"
import type { Lane } from "../../model/timeline.ts"
import { laneName } from "./labels.ts"
import type { ShownLane } from "./rows.ts"

type Props = {
  rows: Array<ShownLane>
  /** The unit of the lane shown on the card. */
  selected: number | undefined
  isOpen: (l: Lane) => boolean
  onToggle: (l: Lane) => void
}

/** The gutter of lane names, indented by depth, with a fold button on subagents that have nested ones. */
export function Names(props: Props) {
  return (
    <div class="tu-tl-names">
      <For each={props.rows}>
        {(r) => (
          <div
            class="tu-tl-name"
            data-selected={props.selected === r.lane.unit || undefined}
            style={{ "padding-left": `${r.lane.depth * 10}px` }}
          >
            <Show when={r.lane.depth > 0}>
              <span class="tu-dim" aria-hidden="true">
                ↳
              </span>
            </Show>
            <span class="tu-tl-label">{laneName(r.lane)}</span>
            <Show when={r.lane.depth > 0 && r.descendants > 0}>
              <button
                type="button"
                class="tu-fold"
                aria-expanded={props.isOpen(r.lane)}
                aria-label={`${props.isOpen(r.lane) ? "Fold" : "Show"} ${r.descendants} nested subagent${r.descendants === 1 ? "" : "s"} of ${laneName(r.lane)}`}
                onClick={() => props.onToggle(r.lane)}
              >
                {props.isOpen(r.lane) ? "−" : `+${r.descendants}`}
              </button>
            </Show>
          </div>
        )}
      </For>
    </div>
  )
}
