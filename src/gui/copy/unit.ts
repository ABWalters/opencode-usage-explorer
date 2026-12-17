import { nextMetric } from "../../model/unit.ts"
import type { Metric } from "../../model/unit.ts"

/** The unit toggle: the unit it shows now, the one a click switches to, and its accessible name. */
export function unitToggle(metric: Metric): {
  label: "Tokens" | "Cost"
  next: Metric
  aria: string
} {
  const next = nextMetric(metric)
  const label = metric === "cost" ? "Cost" : "Tokens"
  return { label, next, aria: `Showing ${metric}. Switch to ${next}` }
}
