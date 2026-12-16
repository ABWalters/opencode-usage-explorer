import { zoneOf } from "../../src/model/zone.ts"
import type { Slice, Totals, TotalsRequest } from "../../src/wire/totals.ts"
import { CATALOG } from "../fixtures/model.ts"
import type { Fixture } from "../fixtures/model.ts"
import { rowTokens } from "../../src/model/rows.ts"
import { modelInfo } from "./model.ts"
import { HOUR } from "../../src/shared/time.ts"

/** The Totals call: per model per hour or per day in [from, to], in the viewer's zone. */
export function totalsOf(fx: Fixture, req: TotalsRequest): Totals {
  const zone = zoneOf(req.tz ?? "UTC")
  const used = new Map<number, number>()
  const slots = new Map<string, Slice & { k: number }>()
  for (const s of fx.sessions) {
    for (const r of s.rows) {
      if (r.t > fx.now || r.t < req.from || r.t > req.to) {
        continue
      }
      used.set(r.k, (used.get(r.k) ?? 0) + rowTokens(r))
      const t = req.bar === "hour" ? Math.floor(r.t / HOUR) * HOUR : zone.dayStart(r.t)
      const slot = `${t}|${r.k}`
      const row = slots.get(slot) ?? {
        k: r.k,
        m: 0,
        t,
        input: 0,
        output: 0,
        reasoning: 0,
        cacheRead: 0,
        cacheWrite: 0,
        cost: 0,
      }
      row.input += r.input
      row.output += r.output
      row.reasoning += r.reasoning
      row.cacheRead += r.cacheRead
      row.cacheWrite += r.cacheWrite
      row.cost += r.cost
      slots.set(slot, row)
    }
  }
  // Largest model first, as readTotals orders them.
  const order = [...used.keys()].sort(
    (a, b) => (used.get(b) as number) - (used.get(a) as number) || a - b,
  )
  const index = new Map(order.map((k, i) => [k, i]))
  const rows: Array<Slice> = [...slots.values()]
    .map(({ k, ...r }) => ({ ...r, m: index.get(k) as number }))
    .sort((a, b) => a.t - b.t || a.m - b.m)
  return {
    models: order.map((k) => modelInfo(CATALOG[k]?.key ?? "")),
    rows,
  }
}
