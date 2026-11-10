import { For } from "solid-js"

/** A two-way pill: the highlight slides to the selected side. Width comes from `--tu-pill`. */
export function Segmented<T extends string>(props: {
  label: string
  options: { id: T; label: string; name?: string }[]
  value: T
  onPick: (id: T) => void
}) {
  return (
    <div
      class="tu-mode"
      role="tablist"
      aria-label={props.label}
      data-index={props.options.findIndex((x) => x.id === props.value)}
    >
      <For each={props.options}>
        {(x) => (
          <button
            type="button"
            role="tab"
            aria-selected={x.id === props.value}
            aria-label={x.name}
            title={x.name}
            onClick={() => props.onPick(x.id)}
          >
            {x.label}
          </button>
        )}
      </For>
    </div>
  )
}
