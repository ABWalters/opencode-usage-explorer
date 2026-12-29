import type { ToolCallsData } from "./types.ts"
import { estimateTokens } from "./estimate.ts"
import { tokensPerCharOf } from "../token-ratio.ts"
import { groupOf } from "./group.ts"
import { isSub } from "./types.ts"
import type { Call } from "../../wire/tools.ts"

/** Exact usage of one session of the tree, from its own messages. */
export type WallSpend = { tokens: number; cost: number; wall: number }

/**
 * What the call builder needs to know about a session: its agent name, its depth in the tree, and
 * the provider of its model (empty when unknown, which uses the default ratio).
 */
export type UnitFacts = { agent: string; depth: number; provider: string }

/** The agent name a session shows as: its own, else `main` for the root and `agent` for subagents. */
const agentName = (u: UnitFacts) => u.agent || (u.depth === 0 ? "main" : "agent")

/**
 * The raw rows as calls: grouped, with estimated result tokens. `units[i]` describes
 * `data.units[i]`. A subagent call carries its child session's exact tokens and cost instead, and
 * its wall time is the child's own (the call only dispatches it); when several calls resumed one
 * child, they share it.
 */
export function buildCalls(
  data: ToolCallsData,
  units: Array<UnitFacts>,
  usage: Map<string, WallSpend>,
): Array<Call> {
  const agents = new Map(
    data.units.map((id, i) => [id, agentName(units[i] ?? { agent: "", depth: 1, provider: "" })]),
  )
  const shares = new Map<string, number>()
  for (const c of data.calls) {
    if (c.child) {
      shares.set(c.child, (shares.get(c.child) ?? 0) + 1)
    }
  }
  return data.calls.map((c, id) => {
    const exact = c.child ? usage.get(c.child) : undefined
    const share = c.child ? (shares.get(c.child) ?? 1) : 1
    return {
      id,
      tool: c.tool,
      group: groupOf(c.tool, c.label, c.sub || agents.get(c.child ?? "")),
      label: c.label,
      at: c.at,
      ms: exact ? exact.wall / share : c.ms,
      tok: exact
        ? exact.tokens / share
        : isSub(c)
          ? 0
          : estimateTokens(c.chars, tokensPerCharOf(units[c.u]?.provider ?? "")),
      cost: exact ? exact.cost / share : 0,
      status: c.status,
      ...(c.exit === undefined ? {} : { exit: c.exit }),
      agent: agents.get(data.units[c.u] ?? "") ?? "agent",
    }
  })
}
