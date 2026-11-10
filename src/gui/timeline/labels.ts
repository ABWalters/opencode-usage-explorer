import { modelColor } from "../../model/colors.ts"
import { compact, usd } from "../../model/format.ts"
import type { Lane } from "../../model/timeline.ts"
import type { Metric } from "../../types.ts"

export const laneName = (l: Lane) => (l.depth === 0 ? "This session" : l.agent || "subagent")

export const laneColor = (l: Lane) => (l.model >= 0 ? modelColor(l.model) : "var(--muted)")

/** The letter on a lane's chip. */
export const laneInitial = (l: Lane) => (l.agent || "?").charAt(0).toUpperCase()

export const unitOf = (metric: Metric) => (metric === "cost" ? "cost" : "tokens")

export const formatValue = (n: number, metric: Metric) => (metric === "cost" ? usd(n) : compact(n))
