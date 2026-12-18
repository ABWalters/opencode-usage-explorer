/** The Session view's strip, map and filter line. */

/** The filter line under the hero, when grouped by Session: only a day can narrow the figures. */
export const SESSION_FILTER_HINT = "Whole period · select a day to see its sessions"

/** The strip's title: "Tokens per day", "Cost per hour". */
export const stripTitle = (unit: string, bar: string) => `${unit} per ${bar}`

/** The strip's line when no day is hovered: the average and the peak bar. */
export const stripStats = (average: string, peakTitle: string, peak: string) =>
  `avg ${average} a day · peak ${peakTitle} ${peak}`

/** The strip's line for a hovered day; the footer says what a click does. */
export const stripHover = (title: string, value: string, action: "select" | "clear") =>
  `${title} · ${value} · its sessions are lit · ${action === "clear" ? "click to clear" : "click to select"}`

/** The strip's line for an hour bar, which has no session split (the sessions read is per day). */
export const stripHour = (title: string, value: string) => `${title} · ${value}`

/** The block map's note: how many of how many sessions it draws, for the period. */
export const mapNote = (shown: number, total: number, range: string, metric: string) =>
  `${total > shown ? `Top ${shown} of ${total}` : `All ${shown}`} sessions · ${range} · block area = ${metric}`

/** The block map's note for a selected day. */
export const dayMapNote = (day: string, metric: string) =>
  `Largest sessions on ${day} · block area = ${metric}`

/** The rest block, drawn dashed and not clickable. */
export const OTHER_SESSIONS = "Other sessions"
