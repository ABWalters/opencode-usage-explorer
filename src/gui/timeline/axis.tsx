import { For } from "solid-js"
import { stamp } from "../../model/dates.ts"
import { elapsed } from "../../model/duration.ts"
import type { Timeline } from "../../model/timeline.ts"

/** Start and end times along the top of the timeline, with each idle gap tagged in the middle. */
export function Axis(props: { tl: Timeline; pct: (ms: number) => number }) {
  return (
    <div class="tu-tl-axis tu-dim" aria-hidden="true">
      <span>{stamp(props.tl.start)}</span>
      <span>{stamp(props.tl.end)}</span>
      <For each={props.tl.idle}>
        {(g) => (
          <span
            class="tu-idle-tag"
            style={{ left: `${(props.pct(g.from) + props.pct(g.to)) / 2}%` }}
          >
            idle {elapsed(g.to - g.from)}
          </span>
        )}
      </For>
    </div>
  )
}
