import { For } from "solid-js"
import { format, percent } from "../../model/format.ts"
import type { SessionDetail } from "../../wire/session.ts"
import { valueOf } from "../../model/unit.ts"
import type { Metric } from "../../model/unit.ts"

/** The session tree's usage split by the agent on each message, largest first. */
export function ByAgent(props: {
  d: SessionDetail
  metric: Metric
  colorOf: (agent: string) => string
}) {
  const whole = () => valueOf(props.d, props.metric)
  return (
    <div class="tu-agentsplit">
      <For each={props.d.split}>
        {(s) => {
          const v = () => valueOf(s, props.metric)
          const share = () => (whole() > 0 ? v() / whole() : 0)
          return (
            <div class="tu-agentrow">
              <span class="tu-agentname">
                <i style={{ background: props.colorOf(s.agent) }} />
                <span>{s.agent}</span>
              </span>
              <span class="tu-share-bar">
                <i style={{ width: `${share() * 100}%`, background: props.colorOf(s.agent) }} />
              </span>
              <span class="tu-num">{format(v(), props.metric)}</span>
              <span class="tu-dim tu-num">{percent(v(), whole())}%</span>
            </div>
          )
        }}
      </For>
    </div>
  )
}
