import { UNKNOWN_AGENT } from "./agent-key.ts"
import { modelKey } from "./model-key.ts"
import { SUBAGENT } from "./tools/types.ts"

/**
 * The rollups of a session tree for `session`: requests by agent and model, and the delegations
 * each agent made. Inputs carry names, counts and times only.
 */

/** One usable request, with its prompt size: the fresh input plus cache reads and writes. */
type RollupRequest = {
  agent: string
  provider: string | null
  model: string | null
  tokens: number
  prompt: number
}

/** One tool call of the tree. `child` is set on a subagent call: the child session it ran. */
type RollupCall = { tool: string; agent?: string; child?: string; at: number }

export type AgentModelRow = {
  agent: string
  model: string
  requests: number
  tokens: number
  /** Mean prompt tokens per request, rounded. */
  meanPrompt: number
  /** The largest prompt of one request. */
  peakPrompt: number
}

export type DelegationRow = {
  agent: string
  /** Subagent calls the agent made. */
  delegations: number
  /** Of those, calls that ran a child session an earlier call had already run. */
  resumes: number
}

const byTokensThenKey = (
  a: { tokens: number; agent: string; model: string },
  b: { tokens: number; agent: string; model: string },
) =>
  b.tokens - a.tokens ||
  (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0) ||
  (a.model < b.model ? -1 : a.model > b.model ? 1 : 0)

/** The key of one agent-and-model row: the display agent and the model key. */
export const rowKeyOf = (agent: string, model: string) => `${agent}\u0000${model}`

/** Requests grouped by agent and model, largest tokens first. */
export function agentModelRollup(requests: Array<RollupRequest>): Array<AgentModelRow> {
  const groups = new Map<string, { row: AgentModelRow; prompts: number }>()
  for (const request of requests) {
    const agent = request.agent === "" ? UNKNOWN_AGENT : request.agent
    const model = modelKey(request.provider ?? "", request.model ?? "")
    const key = rowKeyOf(agent, model)
    const group = groups.get(key) ?? {
      row: { agent, model, requests: 0, tokens: 0, meanPrompt: 0, peakPrompt: 0 },
      prompts: 0,
    }
    group.row.requests++
    group.row.tokens += request.tokens
    group.prompts += request.prompt
    group.row.peakPrompt = Math.max(group.row.peakPrompt, request.prompt)
    groups.set(key, group)
  }
  return [...groups.values()]
    .map(({ row, prompts }) => ({ ...row, meanPrompt: Math.round(prompts / row.requests) }))
    .sort(byTokensThenKey)
}

/**
 * Delegations by the agent that made the call. A resume is a subagent call whose child an earlier
 * call (in time order) had already run, so its child session continued rather than starting.
 */
export function delegationRollup(calls: Array<RollupCall>): Array<DelegationRow> {
  const seen = new Set<string>()
  const rows = new Map<string, DelegationRow>()
  const ordered = calls.filter((call) => call.tool === SUBAGENT).sort((a, b) => a.at - b.at)
  for (const call of ordered) {
    const agent = call.agent === undefined || call.agent === "" ? UNKNOWN_AGENT : call.agent
    const row = rows.get(agent) ?? { agent, delegations: 0, resumes: 0 }
    row.delegations++
    if (call.child !== undefined) {
      if (seen.has(call.child)) {
        row.resumes++
      }
      seen.add(call.child)
    }
    rows.set(agent, row)
  }
  return [...rows.values()].sort(
    (a, b) => b.delegations - a.delegations || (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0),
  )
}
