import { For, Show } from "solid-js"
import { modelColor } from "../../model/colors.ts"
import type { SessionDetail } from "../../model/session-detail.ts"

/** The session's most-used tools, as share bars (top five): what shows without per-call data. */
export function ToolCounts(props: { d: SessionDetail }) {
  const color = () => modelColor(props.d.model)
  const maxTool = () => props.d.tools[0]?.[1] ?? 1

  return (
    <Show when={props.d.tools.length > 0} fallback={<p class="tu-dim">No tool calls</p>}>
      <ul class="tu-tools">
        <For each={props.d.tools.slice(0, 5)}>
          {([name, count]) => (
            <li>
              <span class="tu-tool-name" title={name}>
                {name}
              </span>
              <span class="tu-share-bar">
                <i style={{ width: `${(count / maxTool()) * 100}%`, background: color() }} />
              </span>
              <span class="tu-num">{count}</span>
            </li>
          )}
        </For>
      </ul>
    </Show>
  )
}
