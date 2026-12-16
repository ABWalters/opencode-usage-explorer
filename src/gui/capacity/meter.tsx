import { toneOf } from "../../model/capacity.ts"
import type { PillTone } from "../../model/capacity.ts"

/** A thin gauge of the share used. `neutral` greys it for old data. */
export function Meter(props: { used: number; neutral?: boolean; label: string }) {
  const tone = (): PillTone => (props.neutral ? "stale" : toneOf(props.used))
  return (
    <span
      class="cap-meter"
      data-tone={tone()}
      role="img"
      aria-label={`${props.label}: ${Math.round(props.used)}%`}
    >
      <i style={{ width: `${Math.min(100, props.used)}%` }} />
    </span>
  )
}
