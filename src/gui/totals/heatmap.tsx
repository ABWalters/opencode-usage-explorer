import { For, type JSX } from "solid-js"
import type { heatmap } from "../../model/heatmap.ts"

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"]

/** The daily activity grid: months across the top, weekdays down the side. */
export function Heatmap(props: { heat: ReturnType<typeof heatmap> }) {
  return (
    <section
      class="tu-heat"
      aria-label="Daily activity"
      style={{ "--cols": props.heat.columns.length } as JSX.CSSProperties}
    >
      <div class="tu-heat-months">
        <For each={props.heat.labels}>
          {(l) => <span style={{ "grid-column": String(l.column + 1) }}>{l.text}</span>}
        </For>
      </div>
      <div class="tu-heat-body">
        <div class="tu-heat-days">
          <For each={WEEKDAY_LETTERS}>{(d) => <span>{d}</span>}</For>
        </div>
        <div class="tu-heat-grid">
          <For each={props.heat.columns.flat()}>
            {(cell) =>
              cell ? (
                <i class="tu-cell" data-level={cell.level} data-out={!cell.inRange || undefined} />
              ) : (
                <i class="tu-cell" data-empty />
              )
            }
          </For>
        </div>
      </div>
    </section>
  )
}
