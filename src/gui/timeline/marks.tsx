import { For, Show } from "solid-js"
import { stamp } from "../../model/dates.ts"
import { elapsed } from "../../model/duration.ts"
import type { IdleGap } from "../../model/idle.ts"
import { runSpan } from "../../model/timeline.ts"
import { LANE } from "./constants.ts"
import type { ShownLane } from "./rows.ts"

/** Idle gaps across the plot: a hatched band each, behind the lanes. */
export function IdleMarks(props: { idle: Array<IdleGap>; pct: (ms: number) => number }) {
  return (
    <For each={props.idle}>
      {(g) => (
        <i
          class="tu-idle"
          title={`Idle ${elapsed(g.to - g.from)} · ${stamp(g.from)} – ${stamp(g.to)}`}
          style={{
            left: `${props.pct(g.from)}%`,
            width: `${props.pct(g.to) - props.pct(g.from)}%`,
          }}
        />
      )}
    </For>
  )
}

/** Thin lines from each subagent's dispatch point on its parent's lane down to its own row. */
export function Connectors(props: {
  rows: Array<ShownLane>
  rowOf: Map<number, number>
  pct: (ms: number) => number
}) {
  const parentRow = (r: ShownLane) => props.rowOf.get(r.lane.parentLane) ?? 0
  return (
    <For each={props.rows.filter((r) => r.lane.parentLane >= 0)}>
      {(r) => {
        const x = () => props.pct(r.lane.dispatched)
        const span = runSpan(r.lane)
        return (
          <>
            <i
              class="tu-conn"
              style={{
                left: `${x()}%`,
                top: `${parentRow(r) * LANE + LANE / 2}px`,
                height: `${(r.row - parentRow(r)) * LANE}px`,
              }}
            />
            <i
              class="tu-dot"
              style={{ left: `${x()}%`, top: `${parentRow(r) * LANE + LANE / 2}px` }}
            />
            <Show when={span && props.pct(span.first) > x() ? span : undefined}>
              {(s) => (
                <i
                  class="tu-conn-h"
                  style={{
                    left: `${x()}%`,
                    width: `${props.pct(s().first) - x()}%`,
                    top: `${r.row * LANE + LANE / 2}px`,
                  }}
                />
              )}
            </Show>
          </>
        )
      }}
    </For>
  )
}
