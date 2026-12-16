import { modelColor } from "../../model/colors.ts"
import type { Lane } from "../../model/timeline.ts"
import type { Metric } from "../../model/unit.ts"

export const laneName = (l: Lane) => (l.depth === 0 ? "This session" : l.agent || "subagent")

export const laneColor = (l: Lane) => modelColor(l.model)

/** The letter on a lane's chip. */
export const laneInitial = (l: Lane) => (l.agent || "?").charAt(0).toUpperCase()

export const unitOf = (metric: Metric) => (metric === "cost" ? "cost" : "tokens")
