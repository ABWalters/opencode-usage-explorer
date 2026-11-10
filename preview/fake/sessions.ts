import type { SessionListItem, SessionsData, SessionsRequest } from "../../src/types.ts"
import { CATALOG, type Fixture } from "../fixtures/model.ts"
import { tokensOf } from "./model.ts"

/** The fixture lists this many sessions per metric at most, so the grid stays readable in the preview. */
const PER_METRIC = 8

type Tally = {
  id: string
  title: string
  tokens: number
  cost: number
  first: number
  last: number
  perModel: Map<string, { tokens: number; cost: number }>
}

/** The Sessions call: root sessions with usage in range, the top few by tokens and by cost. */
export function sessionsOf(fx: Fixture, req: SessionsRequest): SessionsData {
  const byRoot: Tally[] = []
  for (const s of fx.sessions) {
    const t: Tally = {
      id: s.id,
      title: s.units[0]?.title || "Untitled session",
      tokens: 0,
      cost: 0,
      first: Infinity,
      last: -Infinity,
      perModel: new Map(),
    }
    for (const r of s.rows) {
      if (r.t < req.from || r.t > req.to) continue
      const key = CATALOG[r.k]?.key ?? ""
      if (req.model !== undefined && key !== req.model) continue
      const v = tokensOf(r)
      t.tokens += v
      t.cost += r.cost
      t.first = Math.min(t.first, r.t)
      t.last = Math.max(t.last, r.t)
      const m = t.perModel.get(key) ?? { tokens: 0, cost: 0 }
      m.tokens += v
      m.cost += r.cost
      t.perModel.set(key, m)
    }
    if (t.tokens > 0) byRoot.push(t)
  }
  const items = new Map<string, SessionListItem>()
  const rank = (metric: "tokens" | "cost") => {
    const all = byRoot
      .filter((t) => t[metric] > 0)
      .sort((a, b) => b[metric] - a[metric] || a.first - b.first)
    for (const t of all.slice(0, Math.min(req.limit, PER_METRIC))) {
      if (items.has(t.id)) continue
      const top = [...t.perModel].sort(
        (a, b) => b[1].cost - a[1].cost || b[1].tokens - a[1].tokens,
      )[0]?.[0]
      items.set(t.id, {
        id: t.id,
        title: t.title,
        tokens: t.tokens,
        cost: t.cost,
        first: t.first,
        last: t.last,
        model: top ? req.models.indexOf(top) : -1,
      })
    }
    return all.length
  }
  const total = { tokens: rank("tokens"), cost: rank("cost") }
  return { sessions: [...items.values()], total, complete: true }
}
