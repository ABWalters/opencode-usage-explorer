import { For } from "solid-js"

/** A two-way pill: the highlight slides to the selected side. Its width comes from `--tu-pill`. */
export function Segmented<T extends string>(props: {
  label: string
  options: Array<{ id: T; label: string }>
  value: T
  onPick: (id: T) => void
}) {
  return (
    <div
      class="tu-seg tu-mode"
      role="tablist"
      aria-label={props.label}
      style={{
        "--n": props.options.length,
        "--i": props.options.findIndex((x) => x.id === props.value),
      }}
    >
      <For each={props.options}>
        {(x) => (
          <button
            type="button"
            role="tab"
            aria-selected={x.id === props.value}
            onClick={() => props.onPick(x.id)}
          >
            {x.label}
          </button>
        )}
      </For>
    </div>
  )
}
