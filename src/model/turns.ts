import type { EventCompaction, EventRequest, EventSession, EventTool } from "./events.ts"
import { modelKey } from "./model-key.ts"
import { EDIT_TOOLS, SUBAGENT } from "./tools/types.ts"
import { rootOf } from "./usage-groups.ts"
import { checkSplit, questionSpans, toolSpans, wallSplit, workSpans } from "./tree-wall.ts"

/**
 * One row per turn: a user message and the work that follows it up to the next user message of
 * the same session, with the work of the child sessions it started. OpenCode records no link from
 * an assistant message to its user message, so order decides: a message belongs to the last user
 * message before it. Times come from `tree-wall`, so overlapping work counts once.
 */

/** A message of a session tree that a turn is built from. Only these three types are read. */
export type TreeMessage = {
  session: string
  message: string
  type: "user" | "assistant" | "compaction"
  /** The position in its session, oldest first. */
  seq: number
  at: number
  /** When the first token arrived (assistant messages), or null when none was recorded. */
  firstToken: number | null
}

/** The model and effort of some of a turn's requests, and how many of them. */
type TurnModel = { model: string; variant: string | null; requests: number }

/** A turn, as `events --turns` prints it. Times are ms; `at` is ISO 8601. */
export type TurnRow = {
  type: "turn"
  /** The root session of the tree the turn belongs to. */
  session: string
  root: string
  parent: null
  depth: 0
  agent: null
  /** When the turn's work starts, within the period. */
  at: string
  /** The user message that starts the turn; null for work no user message started. */
  requestId: string | null
  /** The model and effort of the most requests, the turn's primary; null when it has none. */
  model: string | null
  variant: string | null
  /** Every model and effort the turn used, most requests first. */
  models: Array<TurnModel>
  requests: number
  /** Child sessions whose work is in the turn. */
  childSessions: number
  /** Shell calls that run a check, such as a test or a typecheck. */
  checks: number
  /** Successful edit, write and patch calls, in the turn and its children. */
  edits: number
  filesChanged: boolean
  wallMs: number
  /** Busy time with no tool call running: the model, and gaps between calls. */
  modelMs: number
  checkMs: number
  otherToolMs: number
  /** Time the turn waited for the user (a question), outside busy time. */
  waitingUserMs: number
  /** Wall time that is neither busy nor waiting. */
  idleMs: number
}

type TurnInputs = {
  sessions: Array<EventSession>
  /** User, assistant and compaction messages of the trees, in any order. */
  messages: Array<TreeMessage>
  requests: Array<EventRequest>
  compactions: Array<EventCompaction>
  tools: Array<EventTool>
}

/** The turn filters: the primary model, the primary effort, and only turns that changed files. */
type TurnFilter = { model?: string; variant?: string; changed?: boolean }

/** The turn a message or a session belongs to: its key, and the user message that starts it. */
type Turn = { key: string; user: string | null }

/** A guard against a cycle of spawned sessions; no real tree comes near it. */
const MAX_NESTING = 32

/** Which turn each root message belongs to, and where each child session's work goes. */
function turnResolver(inputs: TurnInputs, parents: Map<string, string | null>) {
  const isRoot = (session: string) => (parents.get(session) ?? null) === null
  const bySession = new Map<string, Array<TreeMessage>>()
  for (const message of inputs.messages) {
    if (isRoot(message.session)) {
      const held = bySession.get(message.session) ?? []
      held.push(message)
      bySession.set(message.session, held)
    }
  }
  const messageTurn = new Map<string, Turn>()
  for (const [session, messages] of bySession) {
    let current: Turn = { key: `session:${session}`, user: null }
    for (const message of [...messages].sort((a, b) => a.seq - b.seq)) {
      if (message.type === "user") {
        current = { key: `user:${message.message}`, user: message.message }
      }
      messageTurn.set(message.message, current)
    }
  }
  // A child session's work goes to the turn of the call that started it, at any depth.
  const spawnOf = new Map<string, { session: string; message: string }>()
  for (const call of inputs.tools) {
    if (call.tool === SUBAGENT && call.child !== undefined) {
      spawnOf.set(call.child, { session: call.session, message: call.message })
    }
  }
  const ofMessage = (session: string, message: string, depth: number): Turn => {
    if (!isRoot(session)) {
      return ofChild(session, depth)
    }
    return messageTurn.get(message) ?? { key: `session:${session}`, user: null }
  }
  const ofChild = (session: string, depth: number): Turn => {
    const spawn = spawnOf.get(session)
    if (spawn === undefined || depth >= MAX_NESTING) {
      return { key: `child:${session}`, user: null }
    }
    return ofMessage(spawn.session, spawn.message, depth + 1)
  }
  return (session: string, message: string) => ofMessage(session, message, 0)
}

type Group = {
  turn: Turn
  root: string
  requests: Array<EventRequest>
  compactions: Array<EventCompaction>
  tools: Array<EventTool>
  sessions: Set<string>
}

/** The model and effort the requests used, most requests first; ties keep the first one used. */
function modelsOf(requests: Array<EventRequest>): Array<TurnModel> {
  const counts = new Map<string, TurnModel>()
  for (const request of requests) {
    const model = modelKey(request.provider, request.model)
    const variant = request.variant === "" ? null : request.variant
    const id = `${model}\u0000${variant ?? ""}`
    const held = counts.get(id)
    if (held === undefined) {
      counts.set(id, { model, variant, requests: 1 })
    } else {
      held.requests++
    }
  }
  return [...counts.values()].sort((a, b) => b.requests - a.requests)
}

/** One turn's row, with the time it starts (for ordering). */
function rowOf(group: Group, parents: Map<string, string | null>) {
  const calls = group.tools.map((call) => ({ tool: call.tool, at: call.at, ms: call.ms }))
  const checkCalls = group.tools.filter((call) => Boolean(call.check))
  const work = workSpans(
    group.requests.map((request) => ({ at: request.started, ended: request.ended })),
    group.compactions.map((c) => ({ kind: "compaction", at: c.created, ended: c.ended })),
    calls,
  )
  const tools = toolSpans(calls)
  const waits = questionSpans(calls)
  const split = wallSplit({ work, tools, waits })
  const parts = checkSplit({
    work,
    tools,
    checks: toolSpans(checkCalls.map((call) => ({ tool: call.tool, at: call.at, ms: call.ms }))),
  })
  // With no span at all, the turn starts at its first item, not at zero.
  const firstAt = Math.min(
    ...group.requests.map((request) => request.started),
    ...group.compactions.map((c) => c.created),
    ...group.tools.map((call) => call.at),
  )
  const startedAt = work.length + waits.length > 0 ? split.startedAt : firstAt
  const edits = group.tools.filter((call) => EDIT_TOOLS.has(call.tool) && call.status === "ok")
  const models = modelsOf(group.requests)
  const primary = models[0]
  const childSessions = [...group.sessions].filter((s) => (parents.get(s) ?? null) !== null)
  return {
    startedAt,
    row: {
      type: "turn",
      session: group.root,
      root: group.root,
      parent: null,
      depth: 0,
      agent: null,
      at: new Date(startedAt).toISOString(),
      requestId: group.turn.user,
      model: primary?.model ?? null,
      variant: primary?.variant ?? null,
      models,
      requests: group.requests.length,
      childSessions: childSessions.length,
      checks: checkCalls.length,
      edits: edits.length,
      filesChanged: edits.length > 0,
      wallMs: split.wallMs,
      modelMs: split.modelMs,
      checkMs: parts.checkMs,
      otherToolMs: parts.otherToolMs,
      waitingUserMs: split.waitingUserMs,
      idleMs: split.idleMs,
    } satisfies TurnRow,
  }
}

/** The turn rows of the inputs, oldest first, keeping those the filter wants. */
export function buildTurns(inputs: TurnInputs, filter: TurnFilter = {}): Array<TurnRow> {
  const parents = new Map(inputs.sessions.map((session) => [session.id, session.parentId]))
  const turnOf = turnResolver(inputs, parents)
  const groups = new Map<string, Group>()
  const groupFor = (session: string, message: string) => {
    const turn = turnOf(session, message)
    let group = groups.get(turn.key)
    if (group === undefined) {
      group = {
        turn,
        root: rootOf(session, parents),
        requests: [],
        compactions: [],
        tools: [],
        sessions: new Set(),
      }
      groups.set(turn.key, group)
    }
    group.sessions.add(session)
    return group
  }
  for (const request of inputs.requests) {
    groupFor(request.session, request.message).requests.push(request)
  }
  for (const compaction of inputs.compactions) {
    groupFor(compaction.session, compaction.message).compactions.push(compaction)
  }
  for (const call of inputs.tools) {
    groupFor(call.session, call.message).tools.push(call)
  }
  return [...groups.values()]
    .map((group) => rowOf(group, parents))
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((entry) => entry.row)
    .filter((row) => wanted(row, filter))
}

const wanted = (row: TurnRow, filter: TurnFilter) =>
  (filter.model === undefined || row.model === filter.model) &&
  (filter.variant === undefined || row.variant === filter.variant) &&
  (filter.changed !== true || row.filesChanged)
