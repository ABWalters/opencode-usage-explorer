import { buildEvents } from "../model/events.ts"
import type { EventSession, EventTool, TextMode } from "../model/events.ts"
import { rootOf } from "../model/usage-groups.ts"
import { sessionTree } from "../server/db/readers/tree.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
import { firstCreated } from "../server/db/store/query.ts"
import type { Window } from "../server/db/store/query.ts"
import { eventCompactions, eventRequests } from "../server/db/store/events-query.ts"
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
  openCommandStore,
  inSnapshot,
  storePeriod,
} from "./store-read.ts"
import type { ResolvedPeriod } from "./period.ts"

/**
 * The version 1 header of `events --json`, the first line. Rows follow, one JSON object per line.
 * Every row has `type`, `session`, `root`, `parent`, `depth`, `agent`, `at` and `requestId`; the
 * other fields depend on the type. The header names the period, what the text mode is, and how
 * many temp-directory sessions were left out.
 */
const EVENTS_SCHEMA_VERSION = 1

/** The longest command, path or error a text row keeps in the reader, in characters. */
const READ_TEXT_MAX = 4000

/** Text rows keep this many characters unless `--full-text` is given. */
const CLIP_TEXT_MAX = 300

/** Store state the command needs, read in one snapshot. */
type Snapshot = {
  period: ResolvedPeriod
  syncedAt: number | null
  members: Array<string>
  sessions: Array<EventSession>
  requests: ReturnType<typeof eventRequests>
  compactions: ReturnType<typeof eventCompactions>
  excludedTemp: number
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

function readSnapshot(
  store: Parameters<typeof sessionRows>[0],
  args: EventsArgs,
  period: ResolvedPeriod,
): Snapshot {
  const window: Window = { from: period.from, to: period.to, excludeTemp: !args.includeTemp }
  const { members: all, rows } = membersOf(store, args, window)
  // Sessions in temp directories are left out unless asked for, as every count report leaves them out.
  const temp = args.includeTemp ? new Set<string>() : tempSessionIds(store)
  const members = all.filter((id) => !temp.has(id))
  const memberSet = new Set(members)
  return {
    period,
    syncedAt: readMeta(store)?.syncedAt ?? null,
    members,
    sessions: rows
      .filter((row) => memberSet.has(row.id))
      .map((row) => ({ id: row.id, parentId: row.parentId })),
    requests: eventRequests(store, members, window),
    compactions: eventCompactions(store, members, window),
    excludedTemp: args.includeTemp ? 0 : excludedTempSessions(store, window),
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
    agent: call.agent ?? "",
    at: call.at,
    ms: unfinished ? null : call.ms,
    status: unfinished ? "unfinished" : call.status,
    ...(call.exit === undefined ? {} : { exit: call.exit }),
    ...(call.child === undefined ? {} : { child: call.child }),
    ...(call.sub === undefined ? {} : { sub: call.sub }),
    ...(call.path === undefined ? {} : { path: call.path }),
    ...(call.changedLines === undefined ? {} : { changedLines: call.changedLines }),
    ...(call.error === undefined ? {} : { error: call.error }),
  }
}

/**
 * `events`: the requests, tool calls, edits, subagent calls, compactions and text turns of the
 * session trees in the period, one JSON object per line after a header. Store figures come from
 * the store; tool calls and text are read live, masked, and never stored. Temp-directory sessions
 * are left out unless `--include-temp` is given, and the header counts them.
 */
export async function executeEvents(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseEventsArgs(args)
  const { config, store } = openCommandStore(parsed, now, env)
  let snapshot: Snapshot
  try {
    snapshot = inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      return readSnapshot(store, parsed, period)
    })
  } finally {
    store.close()
  }
  const { period } = snapshot
  const range = { from: period.from, to: period.to }
  // Command and input text are read in full so the first line of a command classifies correctly;
  // the rows then clip them to what the text mode asks for.
  const calls = liveToolCalls(config.path, snapshot.members, range, {
    detail: true,
    labelMax: READ_TEXT_MAX,
  })
  const texts = parsed.text === "off" ? [] : liveEventTexts(config.path, snapshot.members, range)
  const rows = buildEvents(
    {
      sessions: snapshot.sessions,
      requests: snapshot.requests,
      compactions: snapshot.compactions,
      tools: calls.map(toolOf),
      texts,
    },
    { text: parsed.text, textMax: CLIP_TEXT_MAX, types: parsed.types, agent: parsed.agent },
  )
  const header = {
    type: "header",
    schemaVersion: EVENTS_SCHEMA_VERSION,
    period: {
      from: period.fromDate,
      to: period.toDate,
      timeZone: period.timeZone,
      kind: period.kind,
    },
    syncedAt: snapshot.syncedAt === null ? null : new Date(snapshot.syncedAt).toISOString(),
    text: parsed.text satisfies TextMode,
    includeTemp: parsed.includeTemp,
    excluded: { temporaryDirectory: snapshot.excludedTemp },
    filter: {
      session: parsed.session ?? null,
      types: parsed.types === undefined ? null : [...parsed.types],
      agent: parsed.agent ?? null,
    },
  }
  const lines = [header, ...rows].map((line) => JSON.stringify(line))
  return { stdout: `${lines.join("\n")}\n`, exitCode: 0 }
}
