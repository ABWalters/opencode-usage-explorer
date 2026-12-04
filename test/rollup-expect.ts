import type { Database } from "bun:sqlite"
import { expect } from "bun:test"
import type { SessionsRequest } from "../src/types.ts"
import type { sessionsAt, totalsAt } from "./rollup-kit.ts"
import { referenceSessions, referenceTotals } from "./rollup-reference.ts"

/** Totals equal the full-scan reference: same models in order, same cells, costs to float noise. */
export function sameTotals(t: ReturnType<typeof totalsAt>, db: Database, now: number, tz: string) {
  const ref = referenceTotals(db, now, tz)
  expect(t.complete).toBe(true)
  expect(t.models.map((m) => m.key)).toEqual(ref.models)
  expect(t.rows.length).toBe(ref.cells.size)
  for (const r of t.rows) {
    const c = ref.cells.get(`${r.t}|${t.models[r.m]?.key}`)
    expect(c).toBeDefined()
    expect({ ...r, cost: 0 }).toEqual({ ...c, m: r.m, cost: 0 } as never)
    expect(r.cost).toBeCloseTo(c?.cost ?? NaN, 9)
  }
}

export function sameSessions(s: ReturnType<typeof sessionsAt>, db: Database, req: SessionsRequest) {
  const ref = referenceSessions(db, req)
  expect(s.complete).toBe(true)
  expect(s.total).toEqual(ref.total)
  expect(s.sessions.map((x) => x.id).sort()).toEqual([...ref.items.keys()].sort())
  for (const x of s.sessions) {
    const r = ref.items.get(x.id)
    if (!r) throw new Error(`unexpected session ${x.id}`)
    const { tokens, first, last, model, title } = r
    expect({
      tokens: x.tokens,
      first: x.first,
      last: x.last,
      model: x.model,
      title: x.title,
    }).toEqual({
      tokens,
      first,
      last,
      model,
      title,
    })
    expect(x.cost).toBeCloseTo(r.cost, 9)
  }
}
