import { For, Show } from "solid-js"
import type { Call } from "../../model/tools/types.ts"

/** A row of pills where one is pressed. */
export function Seg<T extends string>(props: {
  label: string
  items: { id: T; label: string }[]
  value: T
  onPick: (id: T) => void
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset brings a border and legend the pills don't want
    <div class="tc-seg" role="group" aria-label={props.label}>
      <For each={props.items}>
        {(it) => (
          <button
            type="button"
            aria-pressed={props.value === it.id}
            onClick={() => props.onPick(it.id)}
          >
            {it.label}
          </button>
        )}
      </For>
    </div>
  )
}

/** A share bar: `part` of `whole`, never thinner than a sliver. Hatched for wall time. */
export function Bar(props: { part: number; whole: number; warn?: boolean; wall?: boolean }) {
  const width = () => (props.whole > 0 ? Math.max(1.5, (props.part / props.whole) * 100) : 0)
  return (
    <span class="tc-bar" aria-hidden="true">
      <i
        classList={{ "tc-warn": props.warn, "tc-wall": props.wall }}
        style={{ width: `${width()}%` }}
      />
    </span>
  )
}

/** A name that may outgrow its column: cut with an ellipsis, whole in the tooltip. */
export function Name(props: { text: string; mono?: boolean; title?: string }) {
  return (
    <span classList={{ "tc-name": true, "tc-mono": props.mono }} title={props.title ?? props.text}>
      {props.text}
    </span>
  )
}

/** `timed out` or `exit 2` for a call that did not simply succeed. */
export function Flag(props: { call: Call }) {
  return (
    <Show when={props.call.status !== "ok"}>
      <b class={`tc-flag tc-${props.call.status}`}>
        {props.call.status === "timeout" ? "timed out" : `exit ${props.call.exit ?? "err"}`}
      </b>
    </Show>
  )
}
