/** Local-time date helpers shared by the model and the views. Dates use the local time zone. */

import { HOUR } from "../shared/time.ts"

export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
]
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
export const pad = (n: number) => String(n).padStart(2, "0")

/** Local midnight of the day containing `ms`, shifted by `days` calendar days. */
export function startOfDay(ms: number, days = 0): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime()
}

/**
 * The start of the local hour containing `ms`. It sits on the same grid as the server's hourly
 * buckets (local midnight plus whole hours), so zones offset by half or quarter hours line up.
 */
export function startOfHour(ms: number): number {
  const day = startOfDay(ms)
  return day + Math.floor((ms - day) / HOUR) * HOUR
}

/** Monday-first weekday, 0 = Monday. */
export const weekday = (ms: number) => (new Date(ms).getDay() + 6) % 7

export const shortDate = (ms: number) =>
  `${new Date(ms).getDate()} ${MONTHS[new Date(ms).getMonth()]}`

/** Local midnight of the Monday of the week containing `ms`, shifted by `weeks` weeks. */
export const weekStart = (ms: number, weeks = 0) => startOfDay(ms, -weekday(ms) + 7 * weeks)

/** Local weekday and date like `Tue 17 Nov`. */
export const dayName = (ms: number) => `${WEEKDAYS[weekday(ms)]} ${shortDate(ms)}`

/** Local date and time like `9 Oct 14:05`. */
export function fmtDayTime(ms: number): string {
  const d = new Date(ms)
  return `${shortDate(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The timeline's date and time label; the same text as `fmtDayTime`. */
export const stamp = fmtDayTime
