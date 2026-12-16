import type { Metric } from "../types.ts"

/** A usage total in the chosen metric: its cost, or its tokens. */
export const valueOf = (x: { cost: number; tokens: number }, metric: Metric) =>
  metric === "cost" ? x.cost : x.tokens

/** The unit toggle: the unit it shows now, the one a click switches to, and its accessible name. */
export function unitToggle(metric: Metric): {
  label: "Tokens" | "Cost"
  next: Metric
  aria: string
} {
  const next: Metric = metric === "cost" ? "tokens" : "cost"
  const label = metric === "cost" ? "Cost" : "Tokens"
  return { label, next, aria: `Showing ${metric}. Switch to ${next}` }
}
