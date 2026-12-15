import type { Metric } from "../types.ts"

export function compact(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M`
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`
  return String(Math.round(n))
}

export const usd = (n: number) =>
  `$${n >= 1000 ? Math.round(n).toLocaleString("en-US") : n.toFixed(2)}`

/** Short money for the hero, axis and stats. */
export function money(n: number) {
  if (n >= 1e4) return `$${Math.round(n / 1e3)}K`
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`
  if (n >= 100) return `$${Math.round(n)}`
  if (n >= 10) return `$${n.toFixed(1)}`
  return n === 0 ? "$0" : `$${n.toFixed(2)}`
}

export const format = (n: number, metric: Metric) => (metric === "cost" ? money(n) : compact(n))

/** A block or lane value in full precision: `$12.40` for cost, compact tokens otherwise. */
export const valueText = (n: number, metric: Metric) => (metric === "cost" ? usd(n) : compact(n))

/** An axis label for cost: the digits follow the axis top, so every tick on one axis matches. */
export function costTick(n: number, top: number) {
  if (top >= 1000) return `$${(n / 1000).toFixed(1)}K`
  return `$${n.toFixed(top >= 10 ? 0 : 2)}`
}

export function duration(minutes: number) {
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`
}

/** A span in ms as `42s`, `12m` or `1h 5m`. */
export function elapsed(ms: number) {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  return duration(Math.round(seconds / 60))
}

/** A round axis maximum at or above `value`. */
export function niceMax(value: number) {
  if (!(value > 0)) return 1
  const unit = 10 ** Math.floor(Math.log10(value))
  const step = [1, 2, 2.5, 5, 10].find((s) => s * unit >= value) ?? 10
  return step * unit
}
