/** The plugin's real panel on its own preview fake (preview/fake.ts): the baseline as built. */
import { createSignal } from "solid-js"
import { UsageView } from "@ue/src/gui/panel.tsx"
import { createFakeApi } from "@ue/preview/fake.ts"

export function BuiltPanel(props: { view?: "totals" | "sessions" }) {
  const api = createFakeApi("populated")
  const [visible] = createSignal(true)
  return (
    <div class="sb-panel">
      <UsageView
        api={api}
        refreshMs={3_600_000}
        visible={visible}
        view={props.view}
        capacityOpen={false}
      />
    </div>
  )
}
