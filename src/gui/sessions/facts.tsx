import { duration } from "../../model/duration.ts"
import { compact, percent, usd } from "../../model/format.ts"
import type { SessionDetail } from "../../model/session-detail.ts"

/** The session's numbers at a glance, as a grid of fact cells. */
export function Facts(props: { d: SessionDetail }) {
  const calls = () => props.d.tools.reduce((n, [, c]) => n + c, 0)

  return (
    <div class="tu-facts">
      <Fact
        value={`${percent(props.d.hitRate, 1)}%`}
        label="cache hit rate"
        prominent
      />
      <Fact value={duration(props.d.minutes)} label="duration" />
      <Fact value={String(props.d.messages)} label="messages" />
      <Fact value={String(calls())} label="tool calls" />
      <Fact
        value={props.d.messages > 0 ? usd(props.d.cost / props.d.messages) : "—"}
        label="cost / message"
      />
      <Fact value={compact(props.d.peakContext)} label="peak context" />
    </div>
  )
}

function Fact(props: { value: string; label: string; prominent?: boolean }) {
  return (
    <div data-prominent={props.prominent || undefined}>
      <strong>{props.value}</strong>
      <span>{props.label}</span>
    </div>
  )
}
