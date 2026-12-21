import { rowTokens } from "../model/rows.ts"
import { modelOf } from "../model/model-key.ts"
import { UNKNOWN_AGENT } from "../model/agent-key.ts"
import { zoneOf } from "../model/zone.ts"
import type { ModelInfo } from "../wire/shared.ts"
import type { AgentInfo, Slice, Totals } from "../wire/totals.ts"
import type { TotalsRead } from "./db/readers/totals.ts"
import { HOUR, QUARTER } from "../shared/time.ts"
import { boundTotals } from "./totals-bounds.ts"
import { byCountThenName } from "../model/sort.ts"

type Folded = { model: string; agent: string; t: number } & Omit<Slice, "m" | "a" | "t">

/** Reusable bucket-boundary calculator for one time zone and grouping. */
export function totalsBucketStartFor(tz: string | undefined, bar: "hour" | "day") {
  const zone = zoneOf(tz)
  return (at: number) => {
    if (bar === "day") {
      return zone.dayStart(at)
    }
    const day = zone.dayStart(at)
    return day + Math.floor((at - day) / HOUR) * HOUR
  }
}

/** Keys by usage, largest first, ties by name: stable, so colours stay put as the range changes. */
const rank = (totals: Map<string, number>) =>
  [...totals].sort(
    byCountThenName(
      ([, count]) => count,
      ([key]) => key,
    ),
  )

/**
 * Usage for the Totals view, bucketed in the viewer's time zone: per model and agent per hour or
 * per day. `groups` are per 15-minute quarter, so days and hours that start at :30 or :45 still
 * split correctly. A message with no agent counts under "unknown".
 */
export function foldTotals(
  { groups, sessions }: TotalsRead,
  tz: string | undefined,
  bar: "hour" | "day",
): Totals {
  const bucketStart = totalsBucketStartFor(tz, bar)
  const modelTotal = new Map<string, number>()
  const agentTotal = new Map<string, number>()
  const folded = new Map<string, Folded>()
  for (const g of groups) {
    const agent = g.agent || UNKNOWN_AGENT
    const tokens = rowTokens(g)
    modelTotal.set(g.model, (modelTotal.get(g.model) ?? 0) + tokens)
    agentTotal.set(agent, (agentTotal.get(agent) ?? 0) + tokens)
    const at = g.q * QUARTER
    const t = bucketStart(at)
    const slot = `${t}|${g.model}|${agent}`
    const row = folded.get(slot) ?? {
      model: g.model,
      agent,
      t,
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
    }
    row.input += g.input
    row.output += g.output
    row.reasoning += g.reasoning
    row.cacheRead += g.cacheRead
    row.cacheWrite += g.cacheWrite
    row.cost += g.cost
    folded.set(slot, row)
  }
  const modelOrder = rank(modelTotal)
  const agentOrder = rank(agentTotal)
  const modelAt = new Map(modelOrder.map(([key], i) => [key, i]))
  const agentAt = new Map(agentOrder.map(([key], i) => [key, i]))
  const inSessions = new Map<string, Set<string>>()
  for (const s of sessions) {
    const name = s.agent || UNKNOWN_AGENT
    const ids = inSessions.get(name) ?? new Set<string>()
    ids.add(s.session)
    inSessions.set(name, ids)
  }
  const agentSessions = agentOrder.map(([name]) => inSessions.get(name) ?? new Set<string>())
  const models: Array<ModelInfo> = modelOrder.map(([key]) => modelOf(key))
  const agents: Array<AgentInfo> = agentOrder.map(([name], i) => ({
    name,
    sessions: agentSessions[i]?.size ?? 0,
  }))
  const rows: Array<Slice> = [...folded.values()]
    .map(({ model, agent, ...r }) => ({
      m: indexOf(modelAt, model),
      a: indexOf(agentAt, agent),
      ...r,
    }))
    .sort((a, b) => a.t - b.t || a.m - b.m || a.a - b.a)
  return boundTotals(models, agents, agentSessions, rows)
}

function indexOf(index: Map<string, number>, key: string): number {
  const i = index.get(key)
  if (i === undefined) {
    throw new Error(`${key} has usage rows but no total`)
  }
  return i
}
