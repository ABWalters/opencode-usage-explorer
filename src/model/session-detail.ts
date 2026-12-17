import type { Dataset, Row } from "./dataset.ts"
import { OTHER_AGENT, UNKNOWN_AGENT } from "./agent-key.ts"
import { AGENT_NAMES_MAX } from "../wire/shared.ts"
import type { SessionDetail } from "../wire/session.ts"
import { agentRows, NO_MODEL, topModel } from "./agents.ts"
import type { Extent, Spend } from "./agents.ts"
import { driversOf } from "./drivers.ts"
import { ACTIVITY_BINS } from "../wire/session.ts"
import { idleGaps, warpTime } from "./idle.ts"
import { rowTokens } from "./rows.ts"
import { MINUTE } from "../shared/time.ts"
import { byCountThenName } from "./sort.ts"

export type { SessionDetail } from "../wire/session.ts"

/** The usage per agent, largest first; past the list bound the smallest fold into "other". */
function agentSplit(rows: Array<Row>, names: Array<string>): SessionDetail["split"] {
  const per = new Map<string, { tokens: number; cost: number }>()
  for (const r of rows) {
    const name = names[r.a] ?? UNKNOWN_AGENT
    const s = per.get(name) ?? { tokens: 0, cost: 0 }
    s.tokens += rowTokens(r)
    s.cost += r.cost
    per.set(name, s)
  }
  const all = [...per].map(([agent, s]) => ({ agent, ...s }))
  all.sort((a, b) => b.tokens - a.tokens || a.agent.localeCompare(b.agent))
  if (all.length <= AGENT_NAMES_MAX) {
    return all
  }
  const rest = all.slice(AGENT_NAMES_MAX - 1)
  return [
    ...all.slice(0, AGENT_NAMES_MAX - 1),
    {
      agent: OTHER_AGENT,
      tokens: rest.reduce((n, a) => n + a.tokens, 0),
      cost: rest.reduce((n, a) => n + a.cost, 0),
    },
  ]
}

/**
 * What a whole session is made of: drivers, the tree of agents, idle gaps and the activity strip.
 * Null when the session is unknown or has no messages.
 */
export function sessionDetail(ds: Dataset, session: number): SessionDetail | null {
  const rows = ds.rows.filter((r) => r.s === session).sort((a, b) => a.t - b.t)
  const info = ds.sessions[session]
  if (!rows.length || !info) {
    return null
  }
  let cost = 0
  let total = 0
  let peak = 0
  let first = Infinity
  let last = -Infinity
  const perModel = new Map<number, Spend>()
  const perUnit = new Map<number, Map<number, Spend>>()
  const span = new Map<number, Extent>()
  for (const r of rows) {
    first = Math.min(first, r.t)
    last = Math.max(last, r.e)
    cost += r.cost
    total += rowTokens(r)
    peak = Math.max(peak, r.input + r.cacheRead + r.cacheWrite)
    const m = perModel.get(r.m) ?? { tokens: 0, cost: 0 }
    m.tokens += rowTokens(r)
    m.cost += r.cost
    perModel.set(r.m, m)
    const models = perUnit.get(r.u) ?? new Map<number, Spend>()
    const um = models.get(r.m) ?? { tokens: 0, cost: 0 }
    um.tokens += rowTokens(r)
    um.cost += r.cost
    models.set(r.m, um)
    perUnit.set(r.u, models)
    const sp = span.get(r.u)
    if (sp) {
      sp.messages++
      sp.first = Math.min(sp.first, r.t)
      sp.last = Math.max(sp.last, r.e)
    } else {
      span.set(r.u, { messages: 1, first: r.t, last: r.e })
    }
  }
  const { drivers, tokens } = driversOf(rows, ds.models, cost)
  const inputSide = tokens.cacheRead + tokens.cacheWrite + tokens.input
  const agents = agentRows(ds, session, perUnit, span)
  const rootUnit = agents.find((a) => a.depth === 0)?.unit
  const idle = idleGaps(rows.map((r) => [r.t, r.e]))
  const warp = warpTime(first, last, idle)
  const activity = Array.from({ length: ACTIVITY_BINS }, () => 0)
  for (const r of rows) {
    if (r.u !== rootUnit) {
      continue
    }
    const bin = Math.min(ACTIVITY_BINS - 1, Math.floor(warp(r.t) * ACTIVITY_BINS))
    activity[bin] = activity[bin] + 1
  }
  return {
    first,
    last,
    minutes: Math.round((last - first) / MINUTE),
    tokens: total,
    cost,
    model: topModel(perModel) ?? NO_MODEL,
    messages: rows.length,
    drivers,
    hitRate: inputSide > 0 ? tokens.cacheRead / inputSide : 0,
    peakContext: peak,
    activity,
    idle,
    tools: Object.entries(info.tools).sort(
      byCountThenName(
        ([, n]) => n,
        ([name]) => name,
      ),
    ),
    compactions: info.compactions,
    agents,
    split: agentSplit(rows, ds.agentNames),
    omittedAgents: 0,
  }
}
