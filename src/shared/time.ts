/** Time lengths in milliseconds. The one home for these numbers; the ownership check enforces it. */

export const SECOND = 1000
export const MINUTE = 60 * SECOND
/** The length of one usage slice: a quarter of an hour. */
export const QUARTER = 15 * MINUTE
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** Midnight UTC of the day containing `ms`. */
export const utcDayStart = (ms: number) => Math.floor(ms / DAY) * DAY
