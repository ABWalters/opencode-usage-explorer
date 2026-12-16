import { HOUR, MINUTE, SECOND } from "../shared/time.ts"
import { pad } from "./dates.ts"

type DurationOptions = {
  /** The finest unit shown: milliseconds, seconds or whole minutes. */
  unit: "ms" | "s" | "min"
  /** Show seconds up to the hour (`2m 05s`); otherwise a minute range shows whole minutes. */
  seconds?: boolean
  /** Show tenths of a second under ten seconds (`4.3s`). */
  tenths?: boolean
  /** Pad the smaller part to two digits (`3h 05m`). */
  pad?: boolean
  /** Count days from 24 hours (`3d 4h`); otherwise hours keep counting (`76h 5m`). */
  days?: boolean
  /** Leave out a zero smaller part (`3h`, not `3h 0m`). */
  whole?: boolean
  /** What to show under half a minute, when `unit` is `min` (otherwise `0m`). */
  under?: string
}

/** Hours and minutes, or days and hours, from a whole number of minutes. */
function minutesText(minutes: number, o: DurationOptions): string {
  if (o.days && minutes >= 24 * 60) {
    const hours = Math.round(minutes / 60)
    return hours % 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours / 24}d`
  }
  if (minutes < 60) {
    return `${minutes}m`
  }
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!rest && o.whole) {
    return `${hours}h`
  }
  return `${hours}h ${o.pad ? pad(rest) : rest}m`
}

/**
 * A length of time in ms. It rounds to the finest unit first and only then picks the unit to
 * show, so a value never reads `1000ms`, `60s` or `1d 24h`.
 */
function formatDuration(ms: number, o: DurationOptions): string {
  if (o.unit === "min") {
    return o.under !== undefined && ms < MINUTE / 2
      ? o.under
      : minutesText(Math.round(ms / MINUTE), o)
  }
  const wholeMs = Math.round(ms)
  if (o.unit === "ms" && wholeMs < SECOND) {
    return `${wholeMs}ms`
  }
  const tenth = Math.round(ms / 100) / 10
  if (o.tenths && tenth < 10) {
    return `${tenth.toFixed(1)}s`
  }
  const seconds = Math.round(ms / SECOND)
  if (seconds < 60) {
    return `${seconds}s`
  }
  if (o.seconds && seconds < HOUR / SECOND) {
    return `${Math.floor(seconds / 60)}m ${pad(seconds % 60)}s`
  }
  return minutesText(Math.round(ms / MINUTE), o)
}

/** Run time of a call: `18ms`, `4.3s`, `2m 05s`, `3h 12m`. */
export const fmtMs = (ms: number) =>
  formatDuration(ms, { unit: "ms", tenths: true, seconds: true, pad: true })

/** A span in ms as `42s`, `12m` or `1h 5m`. */
export const elapsed = (ms: number) => formatDuration(ms, { unit: "s" })

/** A whole number of minutes as `5m` or `2h 5m`. */
export const duration = (minutes: number) => formatDuration(minutes * MINUTE, { unit: "min" })

/** A span in ms as `47m`, `3h 12m` or `3d 4h`; under half a minute is `<1m`. */
export const span = (ms: number) =>
  formatDuration(ms, { unit: "min", days: true, whole: true, under: "<1m" })
