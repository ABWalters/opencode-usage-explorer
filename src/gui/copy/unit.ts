import { nextMetric } from "../../model/unit.ts"
import type { Metric } from "../../model/unit.ts"

/** The unit toggle: the unit it shows now, the one a click switches to, and its accessible name. */
export function unitToggle(
  metric: Metric,
  recorded = false,
): {
  label: "Tokens" | "Cost" | "Recorded cost"
  next: Metric
  aria: string
} {
  const next = nextMetric(metric)
  const label = metric === "cost" ? (recorded ? "Recorded cost" : "Cost") : "Tokens"
  const destination = recorded && next === "cost" ? "Recorded cost" : next
  return { label, next, aria: `Showing ${label}. Switch to ${destination}` }
}
