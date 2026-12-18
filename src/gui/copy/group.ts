import type { GroupBy } from "../../model/group.ts"

/** The Group by control's choices. */
export const GROUP_LABEL: Record<GroupBy, string> = {
  model: "Model",
  session: "Session",
}

export const GROUP_BY = "Group by"

/** The two breakdown tables of the Model view, and the hint beside By agent. */
export const BY_MODEL = "By model"
export const BY_AGENT = "By agent"
export const AGENT_HINT = "Subagents count under their own agent"

const SESSIONS_HINT = "subagent usage included in its session"
export const sessionsCount = (shown: number, total: number) =>
  `${total > shown ? `Top ${shown} of ${total}` : `All ${total}`} · ${SESSIONS_HINT}`

/** The chart's title: "Tokens per day by model", or the selected session against the rest. */
export const chartTitle = (unit: string, bar: string, group: GroupBy) =>
  group === "session" ? `${unit} per ${bar} · selected session` : `${unit} per ${bar} by model`

/** What the chart's readout says while the next period loads. */
export const countingText = (dates: string) => `Counting tokens for ${dates}…`

/** The filter line under the hero, when nothing is selected. It keeps its height either way. */
export const FILTER_HINT = "Whole period · select a day or a row to narrow down"
export const SHOW_WHOLE = "Show the whole period"
export const CLEAR_FOCUS = "Clear focus"

/** The hover card's footer, by what a click on its bar does. */
export const DAY_ACTION = {
  only: "Click to show only this day",
  instead: "Click to show this day instead",
  whole: "Click to show the whole period",
} as const

/** The chart readout's average and peak, per bar. */
export const perBar = (bar: "day" | "hour") => (bar === "hour" ? "an hour" : "a day")

export const BACK_TO_NOW = "Back to now"

/** The selected session's readout in the chart. */
export const SELECTED = "Selected"
export const OTHER_SESSIONS = "Other sessions"
export const shareOfPeriod = (percent: number) => `${percent}% of the period`
