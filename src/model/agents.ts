import type { AgentRow } from "../wire/session.ts"
import type { Dataset } from "./dataset.ts"

export type Spend = { tokens: number; cost: number }
export type Extent = { messages: number; first: number; last: number }

/** The model index of a lane or session that sent nothing; `modelColor` paints it muted. */
export const NO_MODEL = -1

/** The key of the entry that cost the most, then used the most. */
export const topModel = (m: Map<number, Spend>) =>
  [...m.entries()].sort((a, b) => b[1].cost - a[1].cost || b[1].tokens - a[1].tokens)[0]?.[0]

/** Every session of the tree that sent or was dispatched, root first. */
export function agentRows(
  ds: Dataset,
  session: number,
  perUnit: Map<number, Map<number, Spend>>,
  span: Map<number, Extent>,
): Array<AgentRow> {
  const agents: Array<AgentRow> = []
  ds.units.forEach((u, unit) => {
    if (u.s !== session) {
      return
    }
    const models = perUnit.get(unit)
    const own = [...(models?.values() ?? [])].reduce(
      (n, v) => ({ tokens: n.tokens + v.tokens, cost: n.cost + v.cost }),
      { tokens: 0, cost: 0 },
    )
    const sp = span.get(unit)
    agents.push({
      unit,
      depth: u.depth,
      agent: u.agent,
      title: u.title,
      model: models ? (topModel(models) ?? NO_MODEL) : NO_MODEL,
      ...own,
      messages: sp?.messages ?? 0,
      first: sp?.first ?? null,
      last: sp?.last ?? null,
      parent: u.parent,
      created: u.created,
    })
  })
  return agents.sort((a, b) => a.depth - b.depth)
}
