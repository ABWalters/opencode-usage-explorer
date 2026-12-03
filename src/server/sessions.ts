import type { Database } from "bun:sqlite"
import type { SessionListItem, SessionsData, SessionsRequest } from "../types.ts"
import { SESSIONS_MAX } from "../wire/sessions.ts"
import { readMeta, rootOf } from "./meta.ts"
import type { Rollup } from "./rollup/index.ts"

type Tally = {
  tokens: number
  cost: number
  first: number
  last: number
  perModel: Map<string, { tokens: number; cost: number }>
}

/**
 * The root sessions with the most usage inside [from, to], by tokens and by cost. `complete` is
 * false while older days in the range are still indexing.
 */
export function readSessions(db: Database, rollup: Rollup, req: SessionsRequest): SessionsData {
  const complete = rollup.sync(req.from)
  const limit = Math.min(req.limit, SESSIONS_MAX)
  const meta = readMeta(db)
  const parents = new Map(meta.map((s) => [s.id, s.parent_id]))
  const titles = new Map(meta.map((s) => [s.id, s.title]))
  const groups = rollup.sessionModels(req.from, req.to)

  const byRoot = new Map<string, Tally>()
  for (const g of groups) {
    const key = g.model
    if (req.model !== undefined && key !== req.model) continue
    const root = rootOf(g.sid, parents)
    const t = byRoot.get(root) ?? {
      tokens: 0,
      cost: 0,
      first: g.first,
      last: g.last,
      perModel: new Map(),
    }
    t.tokens += g.tokens
    t.cost += g.cost
    t.first = Math.min(t.first, g.first)
    t.last = Math.max(t.last, g.last)
    const m = t.perModel.get(key) ?? { tokens: 0, cost: 0 }
    m.tokens += g.tokens
    m.cost += g.cost
    t.perModel.set(key, m)
    byRoot.set(root, t)
  }

  const items = new Map<string, SessionListItem>()
  const rank = (metric: "tokens" | "cost") => {
    const all = [...byRoot]
      .filter(([, t]) => t[metric] > 0)
      .sort((a, b) => b[1][metric] - a[1][metric] || a[1].first - b[1].first)
    for (const [id, t] of all.slice(0, limit)) {
      if (items.has(id)) continue
      const top = [...t.perModel].sort(
        (a, b) => b[1].cost - a[1].cost || b[1].tokens - a[1].tokens,
      )[0]?.[0]
      items.set(id, {
        id,
        title: titles.get(id) || "Untitled session",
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
  return { sessions: [...items.values()], total, complete }
}
