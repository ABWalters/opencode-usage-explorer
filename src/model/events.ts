import { UNKNOWN_AGENT } from "./agent-key.ts"
import type { Check, CheckKind } from "./check-kind.ts"
import { callSpansByMessage, requestTiming } from "./event-timing.ts"
import { modelKey } from "./model-key.ts"
import { clipLabel } from "./tools/label.ts"
import { shellGroup } from "./tools/shell-group.ts"
import { EDIT_TOOLS, QUESTION, SHELL_TOOLS, SUBAGENT } from "./tools/types.ts"
import { rootOf } from "./usage-groups.ts"
import type { TokenTypes } from "./usage-groups.ts"

/**
 * The event rows of `events`: one row per request, tool call, edit, subagent call, compaction and
 * text turn, each with its session tree, depth and agent. The rows hold metadata by default; text
 * (a command, path, error or message) is added only when the caller asks. Inputs are plain rows
 * the readers built and masked, so this module never sees a secret it could print.
 */

export const EVENT_TYPES = [
  "request",
  "tool",
  "edit",
  "subagent",
  "compaction",
  "user",
  "assistant",
] as const
export type EventType = (typeof EVENT_TYPES)[number]

/** Text is off, clipped to `textMax` characters, or whole. */
export type TextMode = "off" | "clipped" | "full"

/** A session of the tree and its parent, from the store. */
export type EventSession = { id: string; parentId: string | null }

/**
 * A usable request: one assistant message with tokens and a model. `variant` is the effort the
 * message recorded, or "" when none; `firstToken` is when its first token arrived, or null.
 */
export type EventRequest = {
  session: string
  message: string
  started: number
  ended: number
  agent: string
  provider: string
  model: string
  variant: string
  firstToken: number | null
  types: TokenTypes
  cost: number
  finish: string
}

/**
 * One counted request, usable or not, that ran at some point in the window (from its start to its
 * end). `usable` is the request as the request rows give it, or null when it has no tokens or no
 * named model: its time still counts as work, but it is no request for counts or model choice.
 * `tokens` is what the stale filter reads.
 */
export type TimedRequest = {
  session: string
  message: string
  started: number
  ended: number
  tokens: number
  finish: string
  usable: EventRequest | null
}

/** A compaction, with the route that wrote its summary when the store knows it. */
export type EventCompaction = {
  session: string
  message: string
  created: number
  ended: number
  provider: string | null
  model: string | null
  cost: number
  tokens: number
}

/** A tool call the live reader returned, with its detail fields. */
export type EventTool = {
  session: string
  message: string
  tool: string
  /** What the call acted on, masked and cut by the reader. */
  label: string
  /** A shell call's check, read from its whole command by the reader; null when it runs none. */
  check?: Check | null
  agent: string
  at: number
  /** Run time in ms; null when the call never finished. */
  ms: number | null
  status: "ok" | "error" | "timeout" | "unfinished"
  exit?: number
  child?: string
  sub?: string
  path?: string
  changedLines?: number
  /** The input's whole length in characters, before any cut. */
  inputChars?: number
  /** The result text's length in characters; a shell result the model saw is its shown part. */
  resultChars?: number
  /** True when the result was a saved shell output (its header and tail were shown instead). */
  spilled?: boolean
  error?: string
}

/** A user message or a final assistant reply, as its text parts. */
export type EventText = {
  session: string
  message: string
  role: "user" | "assistant"
  at: number
  agent: string
  finish: string
  /** The message text, masked by the reader (cut to the reader's limit). */
  text: string
  /** The message text's whole length in characters, before the reader's cut. */
  chars: number
}

type EventInputs = {
  sessions: Array<EventSession>
  requests: Array<EventRequest>
  compactions: Array<EventCompaction>
  tools: Array<EventTool>
  texts: Array<EventText>
}

type EventOptions = {
  text: TextMode
  /** The longest text shown when `text` is clipped. */
  textMax: number
  types?: ReadonlySet<EventType>
  agent?: string
}

type Base = {
  type: EventType
  session: string
  root: string
  parent: string | null
  depth: number
  /** The agent that acted; null for a user message, which no agent wrote. */
  agent: string | null
  at: string
  requestId: string
}

export type EventRow = Base & Record<string, unknown>

/** Where each session sits in its tree: its root, its parent, and how deep it is. */
function placementOf(sessions: Array<EventSession>) {
  const parents = new Map(sessions.map((session) => [session.id, session.parentId]))
  const placement = new Map<string, { root: string; parent: string | null; depth: number }>()
  for (const session of sessions) {
    const root = rootOf(session.id, parents)
    let depth = 0
    let current = session.id
    while (current !== root && depth < sessions.length) {
      current = parents.get(current) ?? root
      depth++
    }
    placement.set(session.id, { root, parent: session.parentId, depth })
  }
  return placement
}

const UNKNOWN = (agent: string) => (agent === "" ? UNKNOWN_AGENT : agent)

/** The kind of an edited file, from its extension: documentation, or code (the default). */
const DOC_EXTENSIONS = /\.(md|mdx|markdown|txt|rst|adoc)$/i
const docOrCode = (path: string | undefined): "code" | "doc" =>
  path !== undefined && DOC_EXTENSIONS.test(path) ? "doc" : "code"

/** Text of a message as a row shows it, or nothing when text is off. `chars` is its true length. */
function textFields(text: EventText, options: EventOptions) {
  if (options.text === "off") {
    return {}
  }
  return { text: shownText(text.text, options), chars: text.chars }
}

/** Builds every event row for the given inputs, in time order, filtered as the options say. */
export function buildEvents(inputs: EventInputs, options: EventOptions): Array<EventRow> {
  const placement = placementOf(inputs.sessions)
  const place = (session: string) =>
    placement.get(session) ?? { root: session, parent: null, depth: 0 }
  const rows: Array<{ at: number; row: EventRow }> = []
  const push = (
    type: EventType,
    session: string,
    at: number,
    agent: string | null,
    message: string,
    fields: Record<string, unknown>,
  ) => {
    const { root, parent, depth } = place(session)
    rows.push({
      at,
      row: {
        type,
        session,
        root,
        parent,
        depth,
        agent,
        at: new Date(at).toISOString(),
        requestId: message,
        ...fields,
      },
    })
  }

  // Requests and what each compaction followed, so a compaction can report its prompt size.
  const requests = [...inputs.requests].sort((a, b) => a.ended - b.ended)
  const callsOf = callSpansByMessage(inputs.tools)
  for (const request of requests) {
    const tokens: TokenTypes = request.types
    push("request", request.session, request.started, UNKNOWN(request.agent), request.message, {
      model: modelKey(request.provider, request.model),
      variant: request.variant === "" ? null : request.variant,
      tokens: {
        input: tokens.input,
        output: tokens.output,
        reasoning: tokens.reasoning,
        cacheRead: tokens.cacheRead,
        cacheWrite: tokens.cacheWrite,
      },
      recordedUsd: request.cost,
      finish: request.finish,
      ...requestTiming(request, callsOf.get(request.message) ?? []),
    })
  }
  for (const compaction of inputs.compactions) {
    const before = requestBefore(requests, compaction)
    push(
      "compaction",
      compaction.session,
      compaction.created,
      UNKNOWN(before?.agent ?? ""),
      compaction.message,
      {
        model:
          compaction.provider === null || compaction.model === null
            ? null
            : modelKey(compaction.provider, compaction.model),
        promptBefore:
          before === undefined
            ? null
            : before.types.input + before.types.cacheRead + before.types.cacheWrite,
        tokens: compaction.tokens,
        recordedUsd: compaction.cost,
        // No completion time is recorded as the creation time, so the duration is then unknown.
        durationMs:
          compaction.ended > compaction.created ? compaction.ended - compaction.created : null,
      },
    )
  }
  for (const text of inputs.texts) {
    if (text.role === "assistant" && text.finish !== "stop") {
      continue
    }
    push(
      text.role,
      text.session,
      text.at,
      text.role === "user" ? null : UNKNOWN(text.agent),
      text.message,
      {
        ...(text.role === "assistant" ? { finish: text.finish } : {}),
        ...textFields(text, options),
      },
    )
  }
  classifyTools(inputs.tools, push, options, (session) => place(session).root)

  const wanted = (row: EventRow) =>
    (options.types === undefined || options.types.has(row.type)) &&
    (options.agent === undefined || row.agent === options.agent)
  return rows
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.row)
    .filter(wanted)
}

/** The last request of the compaction's session that ended before the compaction was written. */
function requestBefore(requests: Array<EventRequest>, compaction: EventCompaction) {
  let found: EventRequest | undefined
  for (const request of requests) {
    if (request.session === compaction.session && request.ended <= compaction.created) {
      found = request
    }
  }
  return found
}

type Push = (
  type: EventType,
  session: string,
  at: number,
  agent: string,
  message: string,
  fields: Record<string, unknown>,
) => void

/** The text a row shows: none when off, the whole text when full, else clipped to `textMax`. */
function shownText(text: string, options: EventOptions): string {
  return options.text === "full" ? text : clipLabel(text, options.textMax)
}

/**
 * Tool calls in time order, each as a tool, edit or subagent row. Repeats, unchanged-tree checks
 * and resumes are judged here, per session and in time order, so each depends only on what came
 * before it.
 */
function classifyTools(
  tools: Array<EventTool>,
  push: Push,
  options: EventOptions,
  rootOf: (session: string) => string,
) {
  const ordered = [...tools].sort((a, b) => a.at - b.at)
  // Edits and checks are counted per tree: a subagent's edit changes what its parent checks.
  const edits = new Map<string, number>()
  const commands = new Set<string>()
  const checkedAt = new Map<string, number>()
  const children = new Set<string>()
  const textOf = (call: EventTool) =>
    options.text === "off"
      ? {}
      : {
          input: shownText(call.label, options),
          ...(call.inputChars === undefined ? {} : { inputChars: call.inputChars }),
        }

  for (const call of ordered) {
    const agent = UNKNOWN(call.agent)
    const base = { status: call.status, durationMs: call.ms }
    if (call.tool === SUBAGENT) {
      const resume = call.child !== undefined && children.has(call.child)
      if (call.child !== undefined) {
        children.add(call.child)
      }
      push("subagent", call.session, call.at, agent, call.message, {
        ...base,
        targetAgent: call.sub ?? null,
        childId: call.child ?? null,
        resume,
      })
      continue
    }
    if (EDIT_TOOLS.has(call.tool)) {
      if (call.status === "ok") {
        const tree = rootOf(call.session)
        edits.set(tree, (edits.get(tree) ?? 0) + 1)
      }
      push("edit", call.session, call.at, agent, call.message, {
        tool: call.tool,
        kind: docOrCode(call.path),
        changedLines: call.changedLines ?? null,
        status: call.status,
        ...(options.text === "off" || call.path === undefined ? {} : { path: call.path }),
        ...(options.text === "off" || call.error === undefined
          ? {}
          : { error: shownText(call.error, options) }),
      })
      continue
    }
    const shell = SHELL_TOOLS.has(call.tool)
    // A chained line is grouped by the segment that runs the check, not by its first segment.
    const check = shell ? (call.check ?? null) : null
    const checkKind: CheckKind | null = check?.kind ?? null
    const tree = rootOf(call.session)
    const editsNow = edits.get(tree) ?? 0
    let unchangedTree: boolean | null = null
    if (check !== null) {
      // The same check (program and arguments) in the same tree, with no edit between the runs.
      const key = `${tree}\u0000${check.key}`
      const previous = checkedAt.get(key)
      unchangedTree = previous !== undefined && previous === editsNow
      checkedAt.set(key, editsNow)
    }
    let repeat: boolean | null = null
    if (shell && call.label !== "") {
      const key = `${call.session}\u0000${call.label}`
      repeat = commands.has(key)
      commands.add(key)
    }
    push("tool", call.session, call.at, agent, call.message, {
      ...base,
      tool: call.tool,
      group: shell
        ? shellGroup(check?.segment ?? call.label)
        : call.tool === QUESTION
          ? QUESTION
          : call.tool,
      checkKind,
      unchangedTree,
      repeat,
      resultChars: call.resultChars ?? null,
      spilled: call.spilled === true,
      ...(call.exit === undefined ? {} : { exit: call.exit }),
      ...textOf(call),
      ...(options.text === "off" || call.error === undefined
        ? {}
        : { error: shownText(call.error, options) }),
    })
  }
}
