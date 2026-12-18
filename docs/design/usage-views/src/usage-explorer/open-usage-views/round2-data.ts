/** Round 2 helpers: the filters a day selection and a row focus apply to loaded Totals slices. */
import type { JSX } from "solid-js"
import type { Part } from "../fixtures/cast.ts"

const DAY = 86_400_000
/** "m:<index>" for a model row, "a:<agent>" for an agent row. */
export type Focus = `m:${number}` | `a:${string}`

export const short = (id: string) => id.replace("claude-", "")
export const onDay = (d: number) => (p: Part) => p.t >= d && p.t < d + DAY
export const byFocus = (f: Focus | undefined, kind: "m" | "a") => (p: Part) => {
  if (!f || !f.startsWith(`${kind}:`)) return true
  const k = f.slice(2)
  return kind === "m" ? p.model === Number(k) : p.agent === k
}
export const css = (o: Record<string, string | number>) => o as JSX.CSSProperties
/** A share as a whole percent; a non-zero share under 1% says so rather than "0%". */
export const pct = (x: number) => (x > 0 && x < 0.005 ? "<1%" : `${Math.round(x * 100)}%`)
