/** The session's Breakdown tab: the donut's caption when the whole session is shown. */
export const THIS_SESSION = "This session"

/** The tab's note when the selected day is left out of its tables: the header still counts it. */
export const NOT_ITEMISED =
  "This day is too large to list here, so the tables and donut leave it out. The figures above include it."

/** The day's value in the detail's header: "on Wed 16 Dec". */
export const onDay = (day: string) => `on ${day}`

/** The whole session's value under a day's total: "of $15.2 in the whole session". */
export const wholeSession = (value: string) => `of ${value} in the whole session`
