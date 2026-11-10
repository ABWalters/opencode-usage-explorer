import { Show } from "solid-js"
import { PlanRing } from "../capacity/plan-ring.tsx"
import { MachineSelect } from "../machine/select.tsx"
import type { View } from "../state/ui.ts"
import type { Usage } from "../state/use-usage.ts"
import { Segmented } from "./segmented.tsx"

const VIEWS: { id: View; label: string }[] = [
  { id: "totals", label: "Totals" },
  { id: "sessions", label: "Sessions" },
]

/**
 * One row, one column: Mode and the machine at the left, the plan limits ring at the right edge.
 * Mode is hidden while the selected machine is offline (`controls` false); the ring always shows.
 */
export function Header(props: { usage: Usage; controls: boolean }) {
  const { ui, machines, selected, pick, capacity, capacityOpen } = props.usage
  return (
    <header class="tu-top">
      <div class="tu-top-left">
        <Show when={props.controls}>
          <Segmented label="Mode" options={VIEWS} value={ui.view()} onPick={ui.setView} />
        </Show>
        <Show when={machines().length > 1}>
          <MachineSelect machines={machines()} selected={selected()} onPick={pick} />
        </Show>
      </div>
      <div class="tu-top-right">
        <PlanRing limits={capacity} menu={capacityOpen} />
      </div>
    </header>
  )
}
