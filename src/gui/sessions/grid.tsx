import { For, type JSX, Show } from "solid-js"
import { modelColor } from "../../model/colors.ts"
import { fmtDay } from "../../model/dates.ts"
import { compact, usd } from "../../model/format.ts"
import type { Metric, ModelInfo } from "../../types.ts"
import type { Box } from "../state/field.ts"

/** The money value on a block: dollars for cost, compact tokens otherwise. */
const blockValue = (n: number, metric: Metric) => (metric === "cost" ? usd(n) : compact(n))

/** The field of session blocks. Each block is a button; the selected one is marked. */
export function Grid(props: {
  boxes: Box[]
  height: number
  metric: Metric
  currentId?: string
  models: ModelInfo[]
  busy: boolean
  observe: (el: HTMLDivElement) => void
  onPick: (id: string) => void
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the field keeps its group role; markup is fixed
    <div
      class="tu-field"
      ref={props.observe}
      style={{ height: `${props.height}px` }}
      role="group"
      aria-label="Sessions"
      aria-busy={props.busy}
    >
      <For each={props.boxes}>
        {(b) => (
          <Block
            box={b}
            metric={props.metric}
            selected={props.currentId === b.s.id}
            modelName={props.models[b.s.model]?.id ?? ""}
            onPick={props.onPick}
          />
        )}
      </For>
    </div>
  )
}

function Block(props: {
  box: Box
  metric: Metric
  selected: boolean
  modelName: string
  onPick: (id: string) => void
}) {
  const b = props.box
  const fit = Math.min(b.width, b.height)
  const value = () => blockValue(b.s[props.metric], props.metric)
  return (
    <button
      type="button"
      class="tu-block"
      data-selected={props.selected || undefined}
      aria-pressed={props.selected}
      title={`${b.s.title} · ${value()}`}
      aria-label={`${b.s.title}, ${props.modelName}, ${value()}`}
      onClick={() => props.onPick(b.s.id)}
      style={
        {
          left: `${b.left}px`,
          top: `${b.top}px`,
          width: `${b.width}px`,
          height: `${b.height}px`,
          "--c": modelColor(Math.max(0, b.s.model)),
        } as JSX.CSSProperties
      }
    >
      <Show when={fit >= 70 && b.width >= 96}>
        <span class="tu-block-title">{b.s.title}</span>
      </Show>
      <Show when={b.width >= 54 && b.height >= 30}>
        <strong>{value()}</strong>
      </Show>
      <Show when={fit >= 96}>
        <span class="tu-block-date">{fmtDay(b.s.first)}</span>
      </Show>
    </button>
  )
}
