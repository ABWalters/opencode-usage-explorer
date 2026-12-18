import type { Metric } from "./unit.ts"

/** Fewer digits as the number grows: `1.2K`-style tiers, each with its decimals under 100. */
const TIERS = [
  { size: 1e3, symbol: "K", decimals: 0 },
  { size: 1e6, symbol: "M", decimals: 1 },
  { size: 1e9, symbol: "B", decimals: 1 },
] as const

/** A count as `830`, `12K`, `4.2M`, `1.3B`. It rounds first, so 999,600 is `1.0M`, not `1000K`. */
export function compact(n: number) {
  if (Math.round(n) < 1000) {
    return String(Math.round(n))
  }
  for (const [i, { size, symbol, decimals }] of TIERS.entries()) {
    const digits = n >= size * 100 ? 0 : decimals
    const text = (n / size).toFixed(digits)
    if (Number(text) < 1000 || i === TIERS.length - 1) {
      return `${text}${symbol}`
    }
  }
  return String(n)
}

export const usd = (n: number) =>
  `$${n >= 1000 ? Math.round(n).toLocaleString("en-US") : n.toFixed(2)}`

/** Short money for the hero, axis and stats. It rounds first, so $999.60 is `$1.0K`, not `$1000`. */
export function money(n: number) {
  const to = (digits: number) => Number(n.toFixed(digits))
  if (n === 0) {
    return "$0"
  }
  if (n < 10 && to(2) < 10) {
    return `$${n.toFixed(2)}`
  }
  if (n < 100 && to(1) < 100) {
    return `$${n.toFixed(1)}`
  }
  if (n < 1e3 && Math.round(n) < 1e3) {
    return `$${Math.round(n)}`
  }
  if (n < 1e4 && Number((n / 1e3).toFixed(1)) < 10) {
    return `$${(n / 1e3).toFixed(1)}K`
  }
  return `$${Math.round(n / 1e3)}K`
}

export const format = (n: number, metric: Metric) => (metric === "cost" ? money(n) : compact(n))

/** A block or lane value in full precision: `$12.40` for cost, compact tokens otherwise. */
export const valueText = (n: number, metric: Metric) => (metric === "cost" ? usd(n) : compact(n))

/** An axis label for cost: the digits follow the axis top, so every tick on one axis matches. */
export function costTick(n: number, top: number) {
  if (top >= 1000) {
    return `$${(n / 1000).toFixed(1)}K`
  }
  return `$${n.toFixed(top >= 10 ? 0 : 2)}`
}

/** `part` as a whole percent of `whole`; 0 when there is no whole. */
export const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0

/** A round axis maximum at or above `value`. */
export function niceMax(value: number) {
  if (!(value > 0)) {
    return 1
  }
  const unit = 10 ** Math.floor(Math.log10(value))
  const step = [1, 2, 2.5, 5].find((s) => s * unit >= value) ?? 10
  return step * unit
}

/** A bar's height as a share of the chart, from 0 to 1: a bar never climbs past the axis maximum. */
export const barShare = (total: number, max: number) =>
  max > 0 ? Math.min(1, Math.max(0, total / max)) : 0
