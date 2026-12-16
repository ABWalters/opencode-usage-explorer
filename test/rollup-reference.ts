import type { Database } from "bun:sqlite"
import { zoneOf } from "../src/model/zone.ts"
import { LOOKBACK_MS } from "../src/server/db/usage-sql.ts"
import { rootOf } from "../src/server/db/readers/meta.ts"
import type { SessionsRequest } from "../src/types.ts"
import { HOUR } from "./rollup-kit.ts"

type Raw = {
  sid: string
  t: number
  model: string
  cost: number
  tokens: number
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}

/** Every counted message in [from, to], read and parsed in JS (independent of the rollup). */
export function rawUsage(db: Database, from: number, to: number): Raw[] {
  const rows = db
    .query(
      `SELECT session_id AS sid, time_created AS t, data FROM session_message
       WHERE type IN ('assistant', 'compaction') AND time_created >= ? AND time_created <= ?`,
    )
    .all(from, to) as Array<{ sid: string; t: number; data: string }>
  const out: Raw[] = []
  for (const r of rows) {
    const d = JSON.parse(r.data)
    if (d.tokens == null || d.model?.providerID == null || d.model?.id == null) continue
    const tk = d.tokens
    const input = tk.input ?? 0
    const output = tk.output ?? 0
    const reasoning = tk.reasoning ?? 0
    const cacheRead = tk.cache?.read ?? 0
    const cacheWrite = tk.cache?.write ?? 0
    out.push({
      sid: r.sid,
      t: r.t,
      model: `${d.model.providerID}/${d.model.id}`,
      cost: d.cost ?? 0,
      tokens: input + output + reasoning + cacheRead + cacheWrite,
      input,
      output,
      reasoning,
      cacheRead,
      cacheWrite,
    })
  }
  return out
}

/**
 * Reference Totals from a full scan of the source: per model per hour (yesterday on) or per day,
 * largest first.
 */
export function referenceTotals(db: Database, now: number, tz: string) {
  const zone = zoneOf(tz)
  const hourlyFrom = zone.dayStart(zone.dayStart(now) - 1)
  const used = new Map<string, number>()
  const cells = new Map<string, Record<string, number>>()
  for (const r of rawUsage(db, now - LOOKBACK_MS, now)) {
    used.set(r.model, (used.get(r.model) ?? 0) + r.tokens)
    const day = zone.dayStart(r.t)
    const t = r.t >= hourlyFrom ? day + Math.floor((r.t - day) / HOUR) * HOUR : day
    const key = `${t}|${r.model}`
    const c = cells.get(key) ?? {
      t,
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
    }
    c.input += r.input
    c.output += r.output
    c.reasoning += r.reasoning
    c.cacheRead += r.cacheRead
    c.cacheWrite += r.cacheWrite
    c.cost += r.cost
    cells.set(key, c)
  }
  const models = [...used.keys()].sort(
    (a, b) => (used.get(b) as number) - (used.get(a) as number) || a.localeCompare(b),
  )
  return { models, cells }
}

/** Counted usage per root session, ranked the way readSessions ranks it. */
export function referenceSessions(db: Database, req: SessionsRequest) {
  const meta = db.query("SELECT id, parent_id, title FROM session_v2").all() as Array<{
    id: string
    parent_id: string | null
    title: string | null
  }>
  const parents = new Map(meta.map((s) => [s.id, s.parent_id]))
  const titles = new Map(meta.map((s) => [s.id, s.title]))
  type Acc = {
    tokens: number
    cost: number
    first: number
    last: number
    per: Map<string, number[]>
  }
  const roots = new Map<string, Acc>()
  for (const r of rawUsage(db, req.from, req.to)) {
    if (req.model !== undefined && r.model !== req.model) continue
    const root = rootOf(r.sid, parents)
    const a = roots.get(root) ?? { tokens: 0, cost: 0, first: r.t, last: r.t, per: new Map() }
    a.tokens += r.tokens
    a.cost += r.cost
    a.first = Math.min(a.first, r.t)
    a.last = Math.max(a.last, r.t)
    const m = a.per.get(r.model) ?? [0, 0]
    a.per.set(r.model, [m[0] + r.cost, m[1] + r.tokens])
    roots.set(root, a)
  }
  const pick = new Map<
    string,
    { tokens: number; cost: number; first: number; last: number; model: number; title: string }
  >()
  const total = { tokens: 0, cost: 0 }
  for (const metric of ["tokens", "cost"] as const) {
    const all = [...roots].filter(([, a]) => a[metric] > 0)
    total[metric] = all.length
    all.sort((x, y) => y[1][metric] - x[1][metric] || x[1].first - y[1].first)
    for (const [id, a] of all.slice(0, Math.min(req.limit, 50))) {
      if (pick.has(id)) continue
      const top = [...a.per].sort((x, y) => y[1][0] - x[1][0] || y[1][1] - x[1][1])[0]?.[0]
      pick.set(id, {
        tokens: a.tokens,
        cost: a.cost,
        first: a.first,
        last: a.last,
        model: top ? req.models.indexOf(top) : -1,
        title: titles.get(id) || "Untitled session",
      })
    }
  }
  return { items: pick, total }
}
