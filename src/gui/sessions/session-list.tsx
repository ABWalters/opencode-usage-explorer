import { For } from "solid-js"
import { dayName } from "../../model/dates.ts"
import { valueText } from "../../model/format.ts"
import { titleOf } from "../../model/session-title.ts"
import { valueOf } from "../../model/unit.ts"
import type { Metric } from "../../model/unit.ts"
import type { SessionListItem } from "../../wire/sessions.ts"
import { sessionsCount } from "../copy/group.ts"
import { modelColor } from "../ui/model-color.ts"

/**
 * The top-level sessions of the period, ranked. A session's figure includes its subagents, so
 * a row names no agents; the detail's Breakdown tab splits the selected one again.
 */
export function SessionList(props: {
  rows: Array<SessionListItem>
  total: number
  metric: Metric
  currentId: string | undefined
  onPick: (id: string) => void
}) {
  const max = () => valueOf(props.rows[0] ?? { tokens: 1, cost: 1 }, props.metric) || 1
  return (
    <section class="tu-models tu-sessions" aria-label="Sessions">
      <div class="tu-section-head">
        <div class="tu-head-left">
          <h2>By session</h2>
          <span class="tu-dim tu-hint">{sessionsCount(props.rows.length, props.total)}</span>
        </div>
      </div>
      <table>
        <tbody>
          <For each={props.rows}>
            {(s, i) => (
              <tr
                style={{ "--c": modelColor(s.model) }}
                data-selected={s.id === props.currentId || undefined}
              >
                <td>
                  <button
                    type="button"
                    class="tu-sess"
                    aria-pressed={s.id === props.currentId}
                    onClick={() => props.onPick(s.id)}
                  >
                    <span class="tu-rank">{i() + 1}</span>
                    <i style={{ background: modelColor(s.model) }} />
                    <span>{titleOf(s.title)}</span>
                  </button>
                </td>
                <td class="tu-dim tu-wide">{dayName(s.first)}</td>
                <td>
                  <span class="tu-share-bar">
                    <i
                      style={{
                        width: `${(valueOf(s, props.metric) / max()) * 100}%`,
                        background: modelColor(s.model),
                      }}
                    />
                  </span>
                </td>
                <td class="tu-num">{valueText(valueOf(s, props.metric), props.metric)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </section>
  )
}
