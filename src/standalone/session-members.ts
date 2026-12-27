import { UNKNOWN_AGENT } from "../model/agent-key.ts"
import { modelKey } from "../model/model-key.ts"
import { SUBAGENT } from "../model/tools/types.ts"
import type { SessionSum } from "../model/usage-groups.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
import type { MemberEvent, MemberRequest } from "../server/db/store/session-query.ts"
import type { ResolvedPeriod } from "./period.ts"

/** One session of a tree, with its sums in the period when it had usage. */
export type Member = { id: string; parentId: string | null; sum: SessionSum | undefined }

/** The store's answer for one tree: its members, their requests and events, and the period. */
export type TreeView = {
  period: ResolvedPeriod
  root: string
  rootProject: string | null
  members: Array<Member>
  requests: Array<MemberRequest>
  events: Array<MemberEvent>
  syncedAt: number | null
}

/** What one session of a tree did in the period, beyond its usage sums. */
type MemberDetail = {
  /** The agent of its first request, or null when it had none in the period. */
  agent: string | null
  /** Each model it used, in order of first use. */
  models: Array<string>
  /** Run time of its tool calls, ms. */
  toolMs: number
  /** Compactions in the period. */
  compactions: number
}

/**
 * The detail of each session in a tree, keyed by session ID. Every ID gets an entry, so a session
 * with no requests or calls shows zeros and a null agent, not a missing row.
 */
export function memberDetails(
  ids: Array<string>,
  requests: Array<MemberRequest>,
  events: Array<MemberEvent>,
  calls: Array<SessionToolCall>,
): Map<string, MemberDetail> {
  const details = new Map<string, MemberDetail>(
    ids.map((id) => [id, { agent: null, models: [], toolMs: 0, compactions: 0 }]),
  )
  for (const request of requests) {
    const detail = details.get(request.session_id)
    if (detail === undefined) {
      continue
    }
    if (detail.agent === null) {
      detail.agent = request.agent === "" ? UNKNOWN_AGENT : request.agent
    }
    const model = modelKey(request.provider ?? "", request.model ?? "")
    if (!detail.models.includes(model)) {
      detail.models.push(model)
    }
  }
  for (const event of events) {
    if (event.kind === "compaction") {
      const detail = details.get(event.session_id)
      if (detail !== undefined) {
        detail.compactions++
      }
    }
  }
  for (const call of calls) {
    const detail = details.get(call.session)
    // A subagent call's run time is its child's own work, which the child's calls already count.
    if (detail !== undefined && call.tool !== SUBAGENT) {
      detail.toolMs += call.ms
    }
  }
  return details
}

/**
 * Totals over every session in the tree, including ones with no usage in the period. Compactions
 * are summed on their own: their recorded cost is never part of the usage totals.
 */
export function membersTotals(
  members: Array<Member>,
  details: Map<string, MemberDetail>,
  events: Array<MemberEvent>,
) {
  const base = members.reduce(
    (total, { sum }) => ({
      sessions: total.sessions + 1,
      requests: total.requests + (sum?.requests ?? 0),
      tokens: total.tokens + (sum?.tokens ?? 0),
      recordedUsd: total.recordedUsd + (sum?.cost ?? 0),
      resentTokens: total.resentTokens + (sum?.resent ?? 0),
      misses: total.misses + (sum?.misses ?? 0),
      unpriced: total.unpriced + (sum?.unpriced ?? 0),
    }),
    {
      sessions: 0,
      requests: 0,
      tokens: 0,
      recordedUsd: 0,
      resentTokens: 0,
      misses: 0,
      unpriced: 0,
    },
  )
  const toolMs = [...details.values()].reduce((total, detail) => total + detail.toolMs, 0)
  const compactions = events.filter((event) => event.kind === "compaction")
  return {
    ...base,
    toolMs,
    compaction: {
      count: compactions.length,
      recordedUsd: compactions.reduce((total, event) => total + event.cost, 0),
      tokens: compactions.reduce((total, event) => total + event.tokens, 0),
    },
  }
}
