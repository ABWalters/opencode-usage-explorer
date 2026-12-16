export type Metric = "tokens" | "cost"

/** A usage total in the chosen metric: its cost, or its tokens. */
export const valueOf = (x: { cost: number; tokens: number }, metric: Metric) =>
  metric === "cost" ? x.cost : x.tokens

/** The unit a click on the unit toggle switches to. */
export const nextMetric = (metric: Metric): Metric => (metric === "cost" ? "tokens" : "cost")
