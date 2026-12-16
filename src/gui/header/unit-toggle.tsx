import { unitToggle } from "../../model/unit.ts"
import type { Metric } from "../../model/unit.ts"
import { DollarGlyph, TokenGlyph } from "./glyphs.tsx"

/**
 * The unit control in the hero caption: the unit the panel shows (`Tokens` with the token blocks,
 * or `Cost` with the dollar), labelled. A click switches the metric.
 */
export function UnitToggle(props: { metric: Metric; onToggle: (next: Metric) => void }) {
  const unit = () => unitToggle(props.metric)
  return (
    <button
      type="button"
      class="tu-hit tu-unit"
      data-metric={props.metric}
      aria-label={unit().aria}
      title={unit().aria}
      onClick={() => props.onToggle(unit().next)}
    >
      {props.metric === "cost" ? <DollarGlyph /> : <TokenGlyph />}
      <span>{unit().label}</span>
    </button>
  )
}
