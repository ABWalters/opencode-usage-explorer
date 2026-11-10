import type { AgentRow, IdleGap, SessionDetail } from "../types.ts"
import { IDLE_MAX } from "../wire/session.ts"

/**
 * The most sessions one detail lists, ancestors included. Below the contract's `AGENTS_MAX`, so a
 * list kept at this size can never fail the host's check. The rest only count in the totals.
 */
export const AGENTS_KEEP = 300
/** The contract's `tools` list bound: the most distinct tool names one detail lists. */
export const TOOLS_MAX = 300

/**
 * The sessions to list: the costliest `AGENTS_KEEP` (tokens break ties), each with the chain of its
 * ancestors so every lane keeps its parent. A candidate whose chain no longer fits is skipped, so
 * the list never exceeds the budget. Returned in the input's order (depth first).
 */
export function keptAgents(agents: AgentRow[]): AgentRow[] {
  if (agents.length <= AGENTS_KEEP) return agents
  const byUnit = new Map(agents.map((a) => [a.unit, a]))
  const keep = new Set<number>()
  const ranked = [...agents].sort(
    (a, b) => b.cost - a.cost || b.tokens - a.tokens || a.unit - b.unit,
  )
  for (const candidate of ranked) {
    if (keep.size === AGENTS_KEEP) break
    const chain: number[] = []
    for (let a: AgentRow | undefined = candidate; a && !keep.has(a.unit); ) {
      chain.push(a.unit)
      a = byUnit.get(a.parent)
    }
    if (keep.size + chain.length <= AGENTS_KEEP) for (const u of chain) keep.add(u)
  }
  return agents.filter((a) => keep.has(a.unit))
}

/** Unit indexes renumbered to their place in the list; a parent that was dropped reads -1. */
export function renumberAgents(agents: AgentRow[]): AgentRow[] {
  const at = new Map(agents.map((a, i) => [a.unit, i]))
  return agents.map((a, i) => ({ ...a, unit: i, parent: at.get(a.parent) ?? -1 }))
}

/** The longest `IDLE_MAX` gaps, in time order. */
export function keptIdle(idle: IdleGap[]): IdleGap[] {
  if (idle.length <= IDLE_MAX) return idle
  return [...idle]
    .sort((a, b) => b.to - b.from - (a.to - a.from))
    .slice(0, IDLE_MAX)
    .sort((a, b) => a.from - b.from)
}

/** A detail within every list bound. Totals are untouched: they come from the rows, not the lists. */
export function bounded(d: SessionDetail | null): SessionDetail | null {
  if (!d) return null
  const agents = keptAgents(d.agents)
  return {
    ...d,
    agents: renumberAgents(agents),
    omittedAgents: d.agents.length - agents.length,
    idle: keptIdle(d.idle),
    tools: d.tools.slice(0, TOOLS_MAX),
  }
}
