import { For, Show } from "solid-js"
import { percent } from "../../model/format.ts"

export type ShareSegment = {
  id: string
  name: string
  share: number
  color: string
}

/** A proportional strip. Supplying onSelect makes its segments interactive. */
export function ShareStrip(props: {
  segments: Array<ShareSegment>
  label: string
  selected?: string
  dimOthers?: boolean
  onSelect?: (id: string) => void
}) {
  return (
    <div class="tu-share-strip" role="group" aria-label={props.label}>
      <For each={props.segments.map((segment) => segment.id)}>
        {(id) => {
          const segment = () => props.segments.find((item) => item.id === id)
          const selected = () => props.selected === id
          const dim = () => props.dimOthers && !selected()
          return (
            <Show
              when={props.onSelect}
              fallback={
                <span
                  role="img"
                  aria-label={`${segment()?.name}, ${percent(segment()?.share ?? 0, 1)}%`}
                  title={`${segment()?.name} · ${percent(segment()?.share ?? 0, 1)}%`}
                  style={{ flex: `${segment()?.share ?? 0} 1 0`, "--c": segment()?.color }}
                />
              }
            >
              {(onSelect) => (
                <button
                  type="button"
                  aria-label={`Focus ${segment()?.name}`}
                  aria-pressed={selected()}
                  data-dim={dim() || undefined}
                  title={`${segment()?.name} · ${percent(segment()?.share ?? 0, 1)}%`}
                  style={{ flex: `${segment()?.share ?? 0} 1 0`, "--c": segment()?.color }}
                  onClick={() => onSelect()(id)}
                />
              )}
            </Show>
          )
        }}
      </For>
    </div>
  )
}
