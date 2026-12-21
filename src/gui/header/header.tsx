import { Show } from "solid-js"
import { GROUPS } from "../../model/group.ts"
import { PlanRing } from "../capacity/plan-ring.tsx"
import { GROUP_BY, GROUP_LABEL } from "../copy/group.ts"
import { MachineSelect } from "../machine/select.tsx"
import type { Usage } from "../state/use-usage.ts"
import { Segmented } from "./segmented.tsx"

const OPTIONS = GROUPS.map((id) => ({ id, label: GROUP_LABEL[id] }))

/**
 * One row, one column: Group by and the machine at the left, the plan limits ring at the right edge.
 * Group by is hidden while the selected machine is offline (`controls` false); the ring always shows.
 */
export function Header(props: { usage: Usage; controls: boolean; standalone?: boolean }) {
  const { ui, machines, selected, pick, capacity } = props.usage
  return (
    <header class="tu-top" data-standalone={props.standalone || undefined}>
      <Show
        when={props.standalone}
        fallback={
          <>
            <div class="tu-top-left">
              <Show when={props.controls}>
                <span class="tu-label">{GROUP_BY}</span>
                <Segmented
                  label={GROUP_BY}
                  options={OPTIONS}
                  value={ui.group()}
                  onPick={ui.setGroup}
                />
              </Show>
              <Show when={machines().length > 1}>
                <MachineSelect machines={machines()} selected={selected()} onPick={pick} />
              </Show>
            </div>
            <div class="tu-top-right">
              <PlanRing limits={capacity} />
            </div>
          </>
        }
      >
        <h1 class="tu-standalone-title">Usage Explorer</h1>
        <div class="tu-top-right tu-standalone-group">
          <span class="tu-label">{GROUP_BY}</span>
          <Segmented label={GROUP_BY} options={OPTIONS} value={ui.group()} onPick={ui.setGroup} />
        </div>
      </Show>
    </header>
  )
}
