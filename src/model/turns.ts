import { isTempDirectory } from "./temp-dirs.ts"
import type {
  EventCompaction,
  EventRequest,
  EventSession,
  EventTool,
  TimedRequest,
} from "./events.ts"
import { modelKey } from "./model-key.ts"
import { EDIT_TOOLS, SUBAGENT } from "./tools/types.ts"
import { rootOf } from "./usage-groups.ts"
import {
  isStaleCall,
  isStaleRequest,
  minusSpans,
  questionSpans,
  splitTurn,
  toolSpans,
  workSpans,
} from "./tree-wall.ts"
import type { Span } from "./tree-wall.ts"

/**
 * One row per turn. A turn starts at each user message, and at an automation or unlabelled notice
 * that arrives after the session went idle. Its work runs up to the next start in the same session.
 * A subagent notice never starts a turn. OpenCode records no link from a reply to its prompt, so
 * a message belongs to the last start before it. A child session's work goes to the call that
 * started it: the latest such call at or before the work's own time.
 */

/** A message of a session tree that a turn is built from. */
export type TreeMessage = {
  session: string
  message: string
  type: "user" | "assistant" | "compaction" | "idle" | "synthetic"
  /** The position in its session, oldest first. */
  seq: number
  at: number
  /** When the first token arrived (assistant messages), or null when none was recorded. */
  firstToken: number | null
  /** A notice's `metadata.source` (`subagent`, `shell`, …), or null when it has none. */
  source: string | null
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
  /** When the turn's work starts, or when its start message came if it has no work. */
  at: string
  /** The user message that starts the turn; null for an automation or unlabelled notice. */
  requestId: string | null
  /** The primary model and effort: those of the root session's requests the most. Null if none. */
  model: string | null
  variant: string | null
  /** Every model and effort the turn used, root and child requests, most requests first. */
  models: Array<TurnModel>
  /** Usable requests of the turn, child sessions included. */
  requests: number
  /** Child sessions with work in the turn. */
  childSessions: number
  /** Shell calls that run a check, such as a test or a typecheck. */
  checks: number
  /** Successful edit, write and patch calls outside temp and scratch paths. */
  edits: number
  filesChanged: boolean
  wallMs: number
  /** Busy time with no tool call of its own session running, in any session's generation. */
  modelMs: number
  checkMs: number
  otherToolMs: number
  /** Time a question held the turn, outside busy time. */
  waitingUserMs: number
  /** Wall time that is neither busy nor waiting. */
  idleMs: number
}

type TurnInputs = {
  sessions: Array<EventSession>
  /** User, assistant, compaction, idle and synthetic messages of the trees, in any order. */
  messages: Array<TreeMessage>
  /** Every counted request of the trees, usable or not; see `TimedRequest`. */
  requests: Array<TimedRequest>
  compactions: Array<EventCompaction>
  tools: Array<EventTool>
  /**
   * The period. A turn is listed when its prompt falls inside it, and then all of its work counts,
   * even work after the period's end. The inputs must hold that work.
   */
  window: { from: number; to: number }
}

/** The turn filters: the primary model, the primary effort, and only turns that changed files. */
type TurnFilter = { model?: string; variant?: string; changed?: boolean }

/** A turn: its key, the user message (or null) that starts it, when it started and its root. */
type Turn = { key: string; user: string | null; at: number; root: string }

/** A guard against a cycle of spawned sessions; no real tree comes near it. */
const MAX_NESTING = 32

/** Automation and unlabelled notices start a turn; a subagent's notice joins the turn it is in. */
const startsTurn = (message: TreeMessage, idle: boolean) =>
  message.type === "synthetic" && message.source !== "subagent" && idle

/** Each turn start, the turn each root message is in, and each child's spawn calls. */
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
  const starts: Array<Turn> = []
  const messageTurn = new Map<string, Turn>()
  for (const [session, messages] of bySession) {
    let current: Turn = { key: `session:${session}`, user: null, at: 0, root: session }
    let idle = false
    for (const message of [...messages].sort((a, b) => a.seq - b.seq)) {
      if (message.type === "user" || startsTurn(message, idle)) {
        current = {
          key: `${message.type === "user" ? "user" : "auto"}:${message.message}`,
          user: message.type === "user" ? message.message : null,
          at: message.at,
          root: session,
        }
        starts.push(current)
        idle = false
      } else if (message.type === "idle") {
        idle = true
      } else if (message.type !== "synthetic") {
        idle = false
      }
      messageTurn.set(message.message, current)
    }
  }
  const spawns = new Map<string, Array<{ session: string; message: string; at: number }>>()
  for (const call of inputs.tools) {
    if (call.tool === SUBAGENT && call.child !== undefined) {
      const held = spawns.get(call.child) ?? []
      held.push({ session: call.session, message: call.message, at: call.at })
      spawns.set(
        call.child,
        held.sort((a, b) => a.at - b.at),
      )
    }
  }
  // The latest call at or before `at`; before any call, the first one.
  const spawnFor = (child: string, at: number) => {
    const calls = spawns.get(child)
    let chosen = calls?.[0]
    for (const call of calls ?? []) {
      if (call.at <= at) {
        chosen = call
      }
    }
    return chosen
  }
  const ofMessage = (session: string, message: string, at: number, depth: number): Turn => {
    if (!isRoot(session)) {
      return ofChild(session, at, depth)
    }
    return (
      messageTurn.get(message) ?? { key: `session:${session}`, user: null, at: 0, root: session }
    )
  }
  const ofChild = (session: string, at: number, depth: number): Turn => {
    const spawn = spawnFor(session, at)
    if (spawn === undefined || depth >= MAX_NESTING) {
      return { key: `child:${session}`, user: null, at: 0, root: rootOf(session, parents) }
    }
    return ofMessage(spawn.session, spawn.message, spawn.at, depth + 1)
  }
  return {
    starts,
    turnOf: (session: string, message: string, at: number) => ofMessage(session, message, at, 0),
  }
}

type Group = {
  turn: Turn
  /** The usable requests: they count, and they choose the model. */
  requests: Array<EventRequest>
  /** Every counted request: each one's run is work, even when it is not usable. */
  timed: Array<TimedRequest>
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

/** A finished call's span, or null when it never finished. */
const spanOf = (call: EventTool): Span | null =>
  call.ms === null ? null : { start: call.at, end: call.at + call.ms }

/** A notice or an edit path in a temp directory or a `scratch` folder is not a change to keep. */
const isScratch = (path: string | undefined) =>
  path !== undefined && (isTempDirectory(path) || /(^|\/)scratch\//.test(path))

/** One turn's row, with the time it starts (for ordering). */
function rowOf(group: Group, parents: Map<string, string | null>) {
  const calls = group.tools.map((call) => ({ tool: call.tool, at: call.at, ms: call.ms }))
  const work = workSpans(
    group.timed.map((request) => ({ at: request.started, ended: request.ended })),
    group.compactions.map((c) => ({ kind: "compaction", at: c.created, ended: c.ended })),
    calls,
  )
  const waits = questionSpans(calls)
  const checkCalls = group.tools.filter((call) => Boolean(call.check))
  // Each session generates on its own timeline: its own tool calls take time from its requests only.
  const models: Array<Span> = []
  for (const session of group.sessions) {
    const windows: Array<Span> = [
      ...group.timed
        .filter((r) => r.session === session)
        .map((r) => ({ start: r.started, end: r.ended })),
      ...group.compactions
        .filter((c) => c.session === session)
        .map((c) => ({ start: c.created, end: c.ended })),
    ]
    const own = group.tools.flatMap((call) => {
      const span = call.session === session ? spanOf(call) : null
      return span === null ? [] : [span]
    })
    models.push(...minusSpans(windows, own))
  }
  const split = splitTurn({
    work,
    waits,
    models,
    checks: toolSpans(checkCalls.map((call) => ({ tool: call.tool, at: call.at, ms: call.ms }))),
  })
  // With no span at all, the turn starts at its start message, or at its first item when unowned.
  const firstItem = Math.min(
    ...group.timed.map((r) => r.started),
    ...group.compactions.map((c) => c.created),
    ...group.tools.map((call) => call.at),
  )
  const startedAt = work.length + waits.length > 0 ? split.startedAt : group.turn.at || firstItem
  const edits = group.tools.filter(
    (call) => EDIT_TOOLS.has(call.tool) && call.status === "ok" && !isScratch(call.path),
  )
  // The primary model and effort come from the root session's own requests.
  const rootRequests = group.requests.filter((r) => r.session === group.turn.root)
  const primary = modelsOf(rootRequests)[0]
  const childSessions = [...group.sessions].filter((s) => (parents.get(s) ?? null) !== null)
  return {
    startedAt,
    row: {
      type: "turn",
      session: group.turn.root,
      root: group.turn.root,
      parent: null,
      depth: 0,
      agent: null,
      at: new Date(startedAt).toISOString(),
      requestId: group.turn.user,
      model: primary?.model ?? null,
      variant: primary?.variant ?? null,
      models: modelsOf(group.requests),
      requests: group.requests.length,
      childSessions: childSessions.length,
      checks: checkCalls.length,
      edits: edits.length,
      filesChanged: edits.length > 0,
      wallMs: split.wallMs,
      modelMs: split.modelMs,
      checkMs: split.checkMs,
      otherToolMs: split.otherToolMs,
      waitingUserMs: split.waitingUserMs,
      idleMs: split.idleMs,
    } satisfies TurnRow,
  }
}

/** The turn rows of the inputs, oldest first, keeping those the filter wants. */
export function buildTurns(inputs: TurnInputs, filter: TurnFilter = {}): Array<TurnRow> {
  const parents = new Map(inputs.sessions.map((session) => [session.id, session.parentId]))
  const resolver = turnResolver(inputs, parents)
  const groups = new Map<string, Group>()
  const groupOf = (turn: Turn) => {
    let group = groups.get(turn.key)
    if (group === undefined) {
      group = { turn, requests: [], timed: [], compactions: [], tools: [], sessions: new Set() }
      groups.set(turn.key, group)
    }
    return group
  }
  for (const start of resolver.starts) {
    groupOf(start)
  }
  // Requests and calls the session reports leave out as stale: a run that is over two hours and
  // ended in error, or a call of that length that did not end ok, is left out of every figure.
  const requests = inputs.requests.filter(
    (r) => !isStaleRequest({ ms: r.ended - r.started, tokens: r.tokens, finish: r.finish }),
  )
  const tools = inputs.tools.filter(
    (call) => !isStaleCall({ ms: call.ms ?? 0, status: call.status, exit: call.exit }),
  )
  const add = (session: string, message: string, at: number, into: (group: Group) => void) => {
    const turn = resolver.turnOf(session, message, at)
    const group = groupOf(turn)
    group.sessions.add(session)
    into(group)
  }
  for (const request of requests) {
    add(request.session, request.message, request.started, (g) => {
      g.timed.push(request)
      if (request.usable !== null) {
        g.requests.push(request.usable)
      }
    })
  }
  for (const compaction of inputs.compactions) {
    add(compaction.session, compaction.message, compaction.created, (g) =>
      g.compactions.push(compaction),
    )
  }
  for (const call of tools) {
    add(call.session, call.message, call.at, (g) => g.tools.push(call))
  }
  const [from, to] = [inputs.window.from, inputs.window.to]
  return [...groups.values()]
    .flatMap((group) => {
      const inPeriod = group.turn.at >= from && group.turn.at <= to
      return inPeriod ? [rowOf(group, parents)] : []
    })
    .sort((a, b) => a.startedAt - b.startedAt)
    .flatMap((entry) => (wanted(entry.row, filter) ? [entry.row] : []))
}

const wanted = (row: TurnRow, filter: TurnFilter) =>
  (filter.model === undefined || row.model === filter.model) &&
  (filter.variant === undefined || row.variant === filter.variant) &&
  (filter.changed !== true || row.filesChanged)
