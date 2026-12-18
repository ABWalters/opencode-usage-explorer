import type { Bucket } from "./buckets.ts"
import type { Slice } from "../wire/totals.ts"

/**
 * The Model view's rules: which loaded rows a day or a focused row keeps, the shares and the
 * period's average and peak, and what a click clears. All pure; the Totals slices are already
 * loaded, so nothing here reads more data.
 */

/** A row picked in one of the two tables. `index` is into the Totals `models` or `agents`. */
export type Focus = { kind: "model" | "agent"; index: number }

/** Keeps the rows a focus on `kind` allows. No focus, or a focus on the other kind, keeps all. */
export function focusKeep(focus: Focus | null, kind: Focus["kind"]) {
  return (r: Slice) =>
    !focus || focus.kind !== kind || (kind === "model" ? r.m : r.a) === focus.index
}

/** The bar a row falls in: the first bar that ends after it; anything later lands in the last bar. */
export function barIndex(buckets: Array<Bucket>, t: number) {
  const i = buckets.findIndex((b) => t < b.end)
  return i < 0 ? buckets.length - 1 : i
}

/**
 * The selected day, kept as its bar's start (a stable identity while the period is the same), as
 * a bar index. `null` when nothing is selected or the bar is not in this period.
 */
export function selectedBar(buckets: Array<Bucket>, day: number | null): number | null {
  if (day === null) {
    return null
  }
  const i = buckets.findIndex((b) => b.start === day)
  return i < 0 ? null : i
}

/** Keeps the rows of one bar; `null` keeps all of them. */
export const inBar = (buckets: Array<Bucket>, bar: number | null) => (r: Slice) =>
  bar === null || barIndex(buckets, r.t) === bar

/** Both predicates must accept a row. */
export const both =
  <T>(a: (x: T) => boolean, b: (x: T) => boolean) =>
  (x: T) =>
    a(x) && b(x)

/** A part of a whole as a fraction; 0 when there is no whole. */
export const shareOf = (part: number, whole: number) => (whole > 0 ? part / whole : 0)

/** The average and the peak bar of a period's bar totals. The peak is the first of equal bars. */
export function periodStats(totals: Array<number>) {
  const sum = totals.reduce((n, v) => n + v, 0)
  const peak = totals.reduce((best, v, i) => (v > (totals[best] ?? 0) ? i : best), 0)
  return { sum, average: totals.length > 0 ? sum / totals.length : 0, peak }
}

/** A click on a bar: it picks the bar, or clears the selection when that bar is already picked. */
export const pickDay = (current: number | null, picked: number) =>
  current === picked ? null : picked

/** A click on a row: it picks the row, or clears the focus when that row is already focused. */
export function pickFocus(current: Focus | null, picked: Focus): Focus | null {
  return current?.kind === picked.kind && current.index === picked.index ? null : picked
}

/**
 * What a click on a hovered bar will do, which the hover card says. Indexes are bar indexes;
 * `selected` is the picked bar or `null`.
 */
export type DayAction = "only" | "instead" | "whole"
export const dayAction = (selected: number | null, hovered: number): DayAction =>
  selected === null ? "only" : selected === hovered ? "whole" : "instead"
