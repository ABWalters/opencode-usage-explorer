import type { ModelInfo } from "../wire/shared.ts"
import type { AgentInfo, Slice } from "../wire/totals.ts"
import { AGENT_NAMES_MAX, MODELS_MAX } from "../wire/shared.ts"
import { SLICES_MAX } from "../wire/totals.ts"
import { OTHER_AGENT } from "../model/agent-key.ts"
import { OTHER_MODEL } from "../model/model-key.ts"

type Bounded = { models: Array<ModelInfo>; agents: Array<AgentInfo>; rows: Array<Slice> }

const FIELDS = ["input", "output", "reasoning", "cacheRead", "cacheWrite", "cost"] as const

/**
 * Brings Totals inside the contract's limits. `models` and `agents` (with `agentSessions`, the session ids of each) are largest first and `rows`
 * sorted by time, then model, then agent. Past `MODELS_MAX` models or `AGENT_NAMES_MAX` agents, the
 * smallest are folded into one "other" entry (whose sessions are counted once, not per agent) (last in the list, so the big ones keep their
 * colours). Past `SLICES_MAX`, the oldest buckets are dropped, whole, so no bucket is left half
 * there.
 */
export function boundTotals(
  models: Array<ModelInfo>,
  agents: Array<AgentInfo>,
  agentSessions: Array<Set<string>>,
  rows: Array<Slice>,
): Bounded {
  const keptModels = models.length > MODELS_MAX ? MODELS_MAX - 1 : models.length
  const keptAgents = agents.length > AGENT_NAMES_MAX ? AGENT_NAMES_MAX - 1 : agents.length
  const folded = foldRows(rows, keptModels, keptAgents)
  return {
    models: keptModels < models.length ? [...models.slice(0, keptModels), OTHER_MODEL] : models,
    agents:
      keptAgents < agents.length
        ? [
            ...agents.slice(0, keptAgents),
            {
              name: OTHER_AGENT,
              sessions: new Set(agentSessions.slice(keptAgents).flatMap((ids) => [...ids])).size,
              other: true,
            },
          ]
        : agents,
    rows: dropOldest(folded),
  }
}

/** Rows with every model past `models` and agent past `agents` merged into the last-slot entries. */
function foldRows(rows: Array<Slice>, models: number, agents: number): Array<Slice> {
  const sums = new Map<string, Slice>()
  const kept: Array<Slice> = []
  for (const r of rows) {
    if (r.m < models && r.a < agents) {
      kept.push(r)
      continue
    }
    const m = Math.min(r.m, models)
    const a = Math.min(r.a, agents)
    const slot = `${r.t}|${m}|${a}`
    const sum = sums.get(slot) ?? {
      ...r,
      m,
      a,
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
    }
    for (const f of FIELDS) {
      sum[f] += r[f]
    }
    sums.set(slot, sum)
  }
  return [...kept, ...sums.values()].sort((x, y) => x.t - y.t || x.m - y.m || x.a - y.a)
}

function dropOldest(rows: Array<Slice>): Array<Slice> {
  if (rows.length <= SLICES_MAX) {
    return rows
  }
  let start = rows.length - SLICES_MAX
  while (start < rows.length && rows[start]?.t === rows[start - 1]?.t) {
    start++
  }
  return rows.slice(start)
}
