import { topSessions } from "../../src/model/top-sessions.ts"
import type { SessionTally } from "../../src/model/top-sessions.ts"
import { addDay, dayBuckets } from "../../src/model/session-days.ts"
import { zoneOf } from "../../src/model/zone.ts"
import type { SessionsData, SessionsRequest } from "../../src/wire/sessions.ts"
import { CATALOG } from "../fixtures/model.ts"
import type { Fixture } from "../fixtures/model.ts"
import { rowTokens } from "../../src/model/rows.ts"
import { titleOf } from "../../src/model/session-title.ts"

/** The fixture lists this many sessions per metric at most, so the grid stays readable in the preview. */
const PER_METRIC = 8

/** The Sessions call: root sessions with usage in range, the top few by tokens and by cost. */
export function sessionsOf(fx: Fixture, req: SessionsRequest): SessionsData {
  const byRoot: Array<SessionTally> = []
  const dayOf = dayBuckets(zoneOf(req.tz))
  for (const s of fx.sessions) {
    const t: SessionTally = {
      id: s.id,
      title: titleOf(s.units[0]?.title),
      tokens: 0,
      cost: 0,
      first: Infinity,
      last: -Infinity,
      perModel: new Map(),
      days: new Map(),
    }
    for (const r of s.rows) {
      if (r.t < req.from || r.t > req.to) {
        continue
      }
      const key = CATALOG[r.k]?.key ?? ""
      if (req.model !== undefined && key !== req.model) {
        continue
      }
      const v = rowTokens(r)
      t.tokens += v
      t.cost += r.cost
      t.first = Math.min(t.first, r.t)
      t.last = Math.max(t.last, r.t)
      const m = t.perModel.get(key) ?? { tokens: 0, cost: 0 }
      m.tokens += v
      m.cost += r.cost
      t.perModel.set(key, m)
      addDay(t.days, dayOf(r.t), v, r.cost)
    }
    if (t.tokens > 0) {
      byRoot.push(t)
    }
  }
  const top = topSessions(byRoot, req.models, Math.min(req.limit, PER_METRIC))
  return top
}
