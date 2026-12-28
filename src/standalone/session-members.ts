import { UNKNOWN_AGENT } from "../model/agent-key.ts"
import { modelKey } from "../model/model-key.ts"
import { QUESTION, SUBAGENT } from "../model/tools/types.ts"
import type { SessionSum } from "../model/usage-groups.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
import type { MemberEvent, MemberRequest, MemberWork } from "../server/db/store/session-query.ts"
import type { ResolvedPeriod } from "./period.ts"

/** One session of a tree, with its sums in the period when it had usage. */
export type Member = { id: string; parentId: string | null; sum: SessionSum | undefined }

/** The store's answer for one tree: its members, their requests and events, and the period. */
export type TreeView = {
  period: ResolvedPeriod
  root: string
  rootProject: string | null
  members: Array<Member>
  /** Usable requests, for the agent and models of each session. */
  requests: Array<MemberRequest>
  /** Every counted request, usable or not, for the timeline and the wait rule. */
  work: Array<MemberWork>
  events: Array<MemberEvent>
  syncedAt: number | null
  /** Sessions of the tree left out because they ran in a system temp directory. */
  excludedTemp: number
}

/** What one session of a tree did in the period, beyond its usage sums. */
type MemberDetail = {
  /** The agent of its first request, or null when it had none in the period. */
  agent: string | null
  /** Each model it used, in order of first use. */
  models: Array<string>
  /** Run time of its finished tool calls, ms. Subagent and question calls are left out. */
  toolMs: number
  /** Run time of its questions to the user, ms. A wait for the user, not tool work. */
  questionMs: number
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
    ids.map((id) => [id, { agent: null, models: [], toolMs: 0, questionMs: 0, compactions: 0 }]),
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
    if (detail === undefined || call.unfinished) {
      continue
    }
    // A subagent call's run time is its child's own work, which the child's calls already count.
    if (call.tool === QUESTION) {
      detail.questionMs += call.ms
    } else if (call.tool !== SUBAGENT) {
      detail.toolMs += call.ms
    }
  }
  return details
}

/**
 * Totals over every session in the tree, including ones with no usage in the period. Compactions
 * and question waits are kept out of the usage totals and summed on their own.
 */
export function membersTotals(members: Array<Member>, details: Map<string, MemberDetail>) {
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
  const all = [...details.values()]
  return {
    ...base,
    toolMs: all.reduce((total, detail) => total + detail.toolMs, 0),
    questionMs: all.reduce((total, detail) => total + detail.questionMs, 0),
  }
}

/** Compactions as the report names them: their count, recorded USD and tokens. */
export function compactionsOf(events: Array<MemberEvent>) {
  const compactions = events.filter((event) => event.kind === "compaction")
  return {
    count: compactions.length,
    recordedUsd: compactions.reduce((total, event) => total + event.cost, 0),
    tokens: compactions.reduce((total, event) => total + event.tokens, 0),
  }
}
