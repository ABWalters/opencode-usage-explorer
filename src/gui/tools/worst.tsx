import { For, Show } from "solid-js"
import { WORST, WORST_COUNT } from "../../model/tools/rank.ts"
import type { ToolMetric } from "../../model/tools/types.ts"
import { fmtCount, worstHead } from "../copy/tools.ts"
import { createLoad } from "../state/load.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { RetryButton } from "../ui/retry.tsx"
import { CallLine } from "./call-line.tsx"

/**
 * The worst calls of one group under the metric, then a way into the full ranked list. They load
 * when the row opens: one small page of the server's ranking, as long as the row is open.
 */
export function Worst(props: {
  tool: string
  group: string
  n: number
  m: ToolMetric
  list: ListFn
  openCall: number | null
  onCall: (id: number | null) => void
  onSeeAll: () => void
}) {
  const page = createLoad(
    () => ({
      sort: WORST[props.m].sort,
      tool: props.tool,
      group: props.group,
      offset: 0,
      limit: WORST_COUNT,
    }),
    (query) => props.list(query),
  )
  return (
    <li class="tc-worst">
      <span class="tu-dim">{worstHead(props.m)}</span>
      <Show
        when={page.data()}
        fallback={
          <p class="tu-dim">
            {page.error() ? `Couldn't load calls: ${page.error()}` : "Loading calls…"}{" "}
            <Show when={page.error()}>
              <RetryButton onClick={page.retry} />
            </Show>
          </p>
        }
      >
        {(p) => (
          <ul>
            <For each={p().calls}>
              {(c) => (
                <CallLine
                  call={c}
                  m={props.m}
                  open={props.openCall === c.id}
                  onToggle={() => props.onCall(props.openCall === c.id ? null : c.id)}
                />
              )}
            </For>
          </ul>
        )}
      </Show>
      <Show when={props.n > WORST_COUNT}>
        <button type="button" class="tc-link" onClick={props.onSeeAll}>
          See all {fmtCount(props.n)} →
        </button>
      </Show>
    </li>
  )
}
