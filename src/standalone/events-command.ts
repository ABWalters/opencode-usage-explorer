import { buildEvents } from "../model/events.ts"
import type {
  EventRequest,
  EventRow,
  EventSession,
  EventTool,
  EventType,
  TextMode,
} from "../model/events.ts"
import { buildTurns } from "../model/turns.ts"
import type { TurnRow } from "../model/turns.ts"
import { rootOf } from "../model/usage-groups.ts"
import { sessionTree } from "../server/db/readers/tree.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
import { firstCreated } from "../server/db/store/query.ts"
import type { Window } from "../server/db/store/query.ts"
import {
  eventCompactions,
  eventRequests,
  eventTimedRequests,
} from "../server/db/store/events-query.ts"
import {
  excludedTempSessions,
  sessionRows,
  tempSessionIds,
  treesIn,
} from "../server/db/store/usage-query.ts"
import { StoreError } from "../server/db/store/sync.ts"
import { readMeta } from "../server/db/store/schema.ts"
import { parseEventsArgs } from "./events-args.ts"
import type { EventsArgs } from "./events-args.ts"
import {
  liveEventTexts,
  liveToolCalls,
  liveTreeMessages,
  openCommandStore,
  inSnapshot,
  storePeriod,
} from "./store-read.ts"
import type { ResolvedPeriod } from "./period.ts"

/**
 * The version 1 header of `events`, the first line. Rows follow, one JSON object per line.
 * Every row has `type`, `session`, `root`, `parent`, `depth`, `agent`, `at` and `requestId`; the
 * other fields depend on the type. The header names the period, what the text mode is, and how
 * many temp-directory sessions were left out.
 */
const EVENTS_SCHEMA_VERSION = 1

/**
 * The longest command, path, error or message the reader keeps, in characters. A check word is
 * judged from the first line, and the row clips further, so this only bounds what is read. Full
 * text (`--full-text`) reads without a cut.
 */
const READ_TEXT_MAX = 4000

/** The command length the reader keeps when no text is printed: enough to group and classify it. */
const READ_LABEL_MIN = 700

/** Text rows keep this many characters unless `--full-text` is given. */
const CLIP_TEXT_MAX = 300

/**
 * Session trees read and printed together. The rows of a batch are built in memory, so a batch
 * bounds the memory a run holds; batches are printed in tree order as they finish.
 */
const TREES_PER_BATCH = 10

/**
 * The end of time for turn reads. A turn is listed by its prompt, so its work counts whole, even
 * the work after the period's end: nothing is read only up to `to`.
 */
const OPEN_END = Number.MAX_SAFE_INTEGER

/** What the command plans before it reads any event: the period, the trees, and the header facts. */
type Plan = {
  period: ResolvedPeriod
  syncedAt: number | null
  excludedTemp: number
  /** Each tree's member session IDs, in the order the trees were found. */
  trees: Array<Array<string>>
  /** The sessions of the planned trees, by ID. */
  sessions: Map<string, EventSession>
}

/** The sessions of the trees the period touches, or of the one tree that holds `--session`. */
function membersOf(
  store: Parameters<typeof sessionRows>[0],
  args: EventsArgs,
  window: Window,
): { members: Array<string>; rows: ReturnType<typeof sessionRows> } {
  const rows = sessionRows(store)
  const parents = new Map(rows.map((row) => [row.id, row.parentId]))
  if (args.session !== undefined) {
    if (!rows.some((row) => row.id === args.session)) {
      throw new StoreError(`No session has the ID "${args.session}" in OpenCode's data.`)
    }
    const root = rootOf(args.session, parents)
    const links = rows.map((row) => ({ id: row.id, parent_id: row.parentId }))
    return { members: sessionTree(links, root), rows }
  }
  const roots = new Set(treesIn(store, window).map((tree) => tree.root))
  const members = rows.filter((row) => roots.has(rootOf(row.id, parents))).map((row) => row.id)
  return { members, rows }
}

/** Reads the store for the plan: which trees, which sessions, and the header facts. */
function planEvents(
  store: Parameters<typeof sessionRows>[0],
  args: EventsArgs,
  period: ResolvedPeriod,
): Plan {
  const window: Window = { from: period.from, to: period.to, excludeTemp: !args.includeTemp }
  // Turn trees are planned up to the end of time: a prompt near the period's end may have its
  // reply after it.
  const planned: Window = { ...window, to: args.turns ? OPEN_END : window.to }
  const { members: all, rows } = membersOf(store, args, planned)
  // Sessions in temp directories are left out unless asked for, as every count report leaves them out.
  // A session named with --session is read with its tree, even when it runs in a temp directory.
  const namedTemp = args.session !== undefined
  const temp = args.includeTemp || namedTemp ? new Set<string>() : tempSessionIds(store)
  const members = all.filter((id) => !temp.has(id))
  const parents = new Map(rows.map((row) => [row.id, row.parentId]))
  const trees = new Map<string, Array<string>>()
  for (const id of members) {
    const root = rootOf(id, parents)
    const tree = trees.get(root)
    if (tree === undefined) {
      trees.set(root, [id])
    } else {
      tree.push(id)
    }
  }
  const memberSet = new Set(members)
  return {
    period,
    syncedAt: readMeta(store)?.syncedAt ?? null,
    trees: [...trees.values()],
    sessions: new Map(
      rows
        .filter((row) => memberSet.has(row.id))
        .map((row) => [row.id, { id: row.id, parentId: row.parentId }]),
    ),
    excludedTemp: args.includeTemp || namedTemp ? 0 : excludedTempSessions(store, window),
  }
}

/** A tool call as an event input: the reader's fields, with its status named for the rows. */
function toolOf(call: SessionToolCall): EventTool {
  const unfinished = call.unfinished === true
  return {
    session: call.session,
    message: call.message ?? "",
    tool: call.tool,
    label: call.label,
    ...(call.check === undefined ? {} : { check: call.check }),
    agent: call.agent ?? "",
    at: call.at,
    ms: unfinished ? null : call.ms,
    status: unfinished ? "unfinished" : call.status,
    ...(call.exit === undefined ? {} : { exit: call.exit }),
    ...(call.child === undefined ? {} : { child: call.child }),
    ...(call.sub === undefined ? {} : { sub: call.sub }),
    ...(call.path === undefined ? {} : { path: call.path }),
    ...(call.changedLines === undefined ? {} : { changedLines: call.changedLines }),
    ...(call.inputChars === undefined ? {} : { inputChars: call.inputChars }),
    resultChars: call.chars,
    ...(call.spilled === true ? { spilled: true } : {}),
    ...(call.error === undefined ? {} : { error: call.error }),
  }
}

/**
 * The rows of one batch of trees: event rows, or turn rows with `--turns`. Only the readers the
 * requested types need run. Edits, checks and request timing depend on the tool calls, so a
 * request for any of them reads the calls too; a turn needs the calls and every message of its tree.
 */
function batchRows(
  store: Parameters<typeof sessionRows>[0],
  sourcePath: string,
  args: EventsArgs,
  plan: Plan,
  batch: Array<Array<string>>,
): Array<EventRow | TurnRow> {
  const ids = batch.flat()
  const range = { from: plan.period.from, to: plan.period.to }
  // Turns read their work from the period's start to the end of time; rows and events use the period.
  const reads = args.turns ? { from: plan.period.from, to: OPEN_END } : range
  const window: Window = { ...reads, excludeTemp: false }
  const wants = (...types: Array<EventType>) =>
    args.types === undefined || types.some((type) => args.types?.has(type))
  const full = args.text === "full"
  const calls =
    args.turns || wants("tool", "edit", "subagent", "request")
      ? liveToolCalls(sourcePath, ids, reads, {
          detail: true,
          readMax: full ? null : args.text === "off" ? READ_LABEL_MIN : READ_TEXT_MAX,
          labelMax: null,
        })
      : []
  const messages = args.turns || wants("request") ? liveTreeMessages(sourcePath, ids) : []
  const firstTokens = new Map(
    messages.flatMap((m) => (m.firstToken === null ? [] : [[m.message, m.firstToken] as const])),
  )
  const withFirstToken = (request: EventRequest) => ({
    ...request,
    firstToken: firstTokens.get(request.message) ?? null,
  })
  // Turns time every counted request, but only the usable ones are requests for counts and models.
  const timed = args.turns
    ? eventTimedRequests(store, ids, window).map((request) => ({
        ...request,
        usable: request.usable === null ? null : withFirstToken(request.usable),
      }))
    : []
  const requests = args.turns ? [] : eventRequests(store, ids, window).map(withFirstToken)
  const inputs = {
    sessions: ids.flatMap((id) => plan.sessions.get(id) ?? []),
    requests,
    compactions: eventCompactions(store, ids, window),
    tools: calls.map(toolOf),
  }
  if (args.turns) {
    return buildTurns(
      { ...inputs, requests: timed, messages, window: { from: range.from, to: range.to } },
      { model: args.model, variant: args.variant, changed: args.changed },
    )
  }
  // With text off, the texts are read empty: their rows still carry the message metadata.
  const textMax = full ? null : args.text === "off" ? 0 : READ_TEXT_MAX
  const texts = wants("user", "assistant") ? liveEventTexts(sourcePath, ids, range, textMax) : []
  return buildEvents(
    { ...inputs, texts },
    { text: args.text, textMax: CLIP_TEXT_MAX, types: args.types, agent: args.agent },
  )
}

/**
 * The header line: the period, the text mode, the temp count and the filters, as the spec names
 * them. `mode` says whether the rows are events or turns.
 */
function headerOf(args: EventsArgs, plan: Plan) {
  const { period } = plan
  return {
    type: "header",
    schemaVersion: EVENTS_SCHEMA_VERSION,
    mode: args.turns ? "turns" : "events",
    period: {
      from: period.fromDate,
      to: period.toDate,
      timeZone: period.timeZone,
      kind: period.kind,
    },
    syncedAt: plan.syncedAt === null ? null : new Date(plan.syncedAt).toISOString(),
    text: args.text satisfies TextMode,
    includeTemp: args.includeTemp,
    excluded: { temporaryDirectory: plan.excludedTemp },
    filter: {
      session: args.session ?? null,
      types: args.types === undefined ? null : [...args.types],
      agent: args.agent ?? null,
      model: args.model ?? null,
      variant: args.variant ?? null,
      changed: args.changed ? true : null,
    },
  }
}

/**
 * `events`: the requests, tool calls, edits, subagent calls, compactions and text turns of the
 * session trees in the period, one JSON object per line after a header. The header is written
 * first and each batch of trees is written as it is built, so the run never holds the whole period.
 * Rows are in time order within a batch; batches follow the order the trees were found in.
 *
 * With `sink`, each chunk of output goes to it as it is ready and `stdout` is empty. Without it,
 * the output is returned in `stdout`, which is what the tests read. Store figures come from the
 * store; tool calls and text are read live, masked, and never stored. Temp-directory sessions are
 * left out unless `--include-temp` is given, and the header counts them.
 */
export async function executeEvents(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
  sink?: (chunk: string) => void,
  stderr?: (text: string) => void,
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseEventsArgs(args)
  const { config, store } = openCommandStore(parsed, now, env)
  const collected: Array<string> = []
  const write = sink ?? ((chunk: string) => void collected.push(chunk))
  try {
    inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      const plan = planEvents(store, parsed, period)
      write(`${JSON.stringify(headerOf(parsed, plan))}\n`)
      let printed = 0
      for (let start = 0; start < plan.trees.length; start += TREES_PER_BATCH) {
        const batch = plan.trees.slice(start, start + TREES_PER_BATCH)
        const rows = batchRows(store, config.path, parsed, plan, batch)
        printed += rows.length
        if (rows.length > 0) {
          write(`${rows.map((row) => JSON.stringify(row)).join("\n")}\n`)
        }
      }
      // A turn filter that matches nothing is not an error, but it should not look like no work.
      if (
        parsed.turns &&
        printed === 0 &&
        (parsed.model !== undefined || parsed.variant !== undefined)
      ) {
        stderr?.(
          "No turn matched: --model and --variant compare a turn's primary pair (provider/model and effort).\n",
        )
      }
    })
  } finally {
    store.close()
  }
  return { stdout: collected.join(""), exitCode: 0 }
}
