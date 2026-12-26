import { topSessions } from "../model/top-sessions.ts"
import type { SessionTally } from "../model/top-sessions.ts"
import { addDay, dayBuckets } from "../model/session-days.ts"
import { zoneOf } from "../model/zone.ts"
import type { SessionsData, SessionsRequest } from "../wire/sessions.ts"
import { SESSIONS_MAX } from "../wire/sessions.ts"
import type { SessionUsage } from "./db/readers/sessions.ts"
import { rootOf } from "../model/usage-groups.ts"
import { titleOf } from "../model/session-title.ts"
import { QUARTER } from "../shared/time.ts"

/**
 * The root sessions with the most usage, by tokens and by cost, and each listed session's usage per
 * local day in the viewer's zone. Each session's usage rolls up to its root through the session
 * list, read at the same time as the usage; subagents' days roll up with their root's.
 */
export function rankSessions({ rows, meta }: SessionUsage, req: SessionsRequest): SessionsData {
  const limit = Math.min(req.limit, SESSIONS_MAX)
  const parents = new Map(meta.map((s) => [s.id, s.parent_id]))
  const titles = new Map(meta.map((s) => [s.id, s.title]))
  const dayOf = dayBuckets(zoneOf(req.tz))

  const byRoot = new Map<string, SessionTally>()
  for (const g of rows) {
    const key = g.model
    if (req.model !== undefined && key !== req.model) {
      continue
    }
    const root = rootOf(g.sid, parents)
    const t: SessionTally = byRoot.get(root) ?? {
      id: root,
      title: titleOf(titles.get(root)),
      tokens: 0,
      cost: 0,
      first: g.first,
      last: g.last,
      perModel: new Map(),
      days: new Map(),
    }
    t.tokens += g.tokens
    t.cost += g.cost
    t.first = Math.min(t.first, g.first)
    t.last = Math.max(t.last, g.last)
    const m = t.perModel.get(key) ?? { tokens: 0, cost: 0 }
    m.tokens += g.tokens
    m.cost += g.cost
    t.perModel.set(key, m)
    addDay(t.days, dayOf(g.q * QUARTER), g.tokens, g.cost)
    byRoot.set(root, t)
  }

  return topSessions([...byRoot.values()], req.models, limit)
}
