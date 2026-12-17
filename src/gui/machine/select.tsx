import { For } from "solid-js"
import type { Machine } from "../../fleet/types.ts"

/** The machine selector: a native select, shown only when there is more than one machine. */
export function MachineSelect(props: {
  machines: Array<Machine>
  selected?: string
  onPick: (server: string) => void
}) {
  return (
    <label class="tu-machine">
      <span class="tu-dim">Machine</span>
      <select onChange={(e) => props.onPick(e.currentTarget.value)}>
        <For each={props.machines}>
          {(m) => (
            <option value={m.server} selected={m.server === props.selected}>
              {m.online ? m.name : `${m.name} (offline)`}
            </option>
          )}
        </For>
      </select>
    </label>
  )
}
