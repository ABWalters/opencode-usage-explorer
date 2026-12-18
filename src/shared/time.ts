/** Time lengths in milliseconds. The one home for these numbers; the ownership check enforces it. */

export const SECOND = 1000
export const MINUTE = 60 * SECOND
/** The length of one usage slice: a quarter of an hour. */
export const QUARTER = 15 * MINUTE
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** Midnight UTC of the day containing `ms`. */
export const utcDayStart = (ms: number) => Math.floor(ms / DAY) * DAY

/** The longest time range any data call that scans messages may cover, in days. */
export const MAX_WINDOW_DAYS = 30
export const MAX_WINDOW_MS = MAX_WINDOW_DAYS * DAY

/** Why `[from, to]` cannot be read, in one sentence for the user; undefined when it can. */
export function windowProblem(from: number, to: number): string | undefined {
  if (!(to >= from)) {
    return "The time range ends before it starts."
  }
  if (to - from > MAX_WINDOW_MS) {
    return `The time range is longer than ${MAX_WINDOW_DAYS} days. Choose ${MAX_WINDOW_DAYS} days or fewer.`
  }
  return undefined
}
