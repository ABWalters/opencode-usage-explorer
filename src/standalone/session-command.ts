import { readMeta } from "../server/db/store/schema.ts"
import { firstCreated } from "../server/db/store/query.ts"
import { sessionRows, sessionSums } from "../server/db/store/usage-query.ts"
import { memberEvents, memberRequests, memberWork } from "../server/db/store/session-query.ts"
import { sessionTree } from "../server/db/readers/tree.ts"
import { elapsed } from "../model/duration.ts"
import { localDate, rootOf } from "../model/usage-groups.ts"
import type { SessionRow } from "../model/usage-groups.ts"
import { StoreError } from "../server/db/store/sync.ts"
import type { ResolvedPeriod } from "./period.ts"
import {
  inSnapshot,
  liveTitles,
  liveToolCalls,
  openCommandStore,
  storePeriod,
} from "./store-read.ts"
import { parseSessionArgs } from "./usage-args.ts"
import type { SessionArgs } from "./usage-args.ts"
import { formatRecordedUsd } from "./usd.ts"
import { isoOrNull, syncedText } from "./sessions-command.ts"
import { compactionsOf, membersTotals, memberDetails } from "./session-members.ts"
import type { Member, TreeView } from "./session-members.ts"
import { timelineStdout } from "./session-timeline.ts"

/** The `session --json` schema, versioned from 1 with the other phase 2 reports. */
const SCHEMA_VERSION = 1

/**
 * The members a limit keeps, in tree order. The root and the requested session are always kept,
 * even when the limit is smaller; the rest fill up the remaining room in order.
 */
function keepMembers<T extends { id: string }>(
  members: Array<T>,
  limit: number,
  keep: Set<string>,
): Array<T> {
  let room = Math.max(0, limit - keep.size)
  return members.filter((member) => {
    if (keep.has(member.id)) {
      return true
    }
    if (room === 0) {
      return false
    }
    room--
    return true
  })
}

/** Siblings are ordered by creation time, then by ID, so the tree reads the same every time. */
const byCreatedThenId = (a: SessionRow, b: SessionRow) =>
  a.created - b.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Reads the tree in one store snapshot, so a refresh cannot split its figures. */
function readTree(
  store: Parameters<typeof sessionRows>[0],
  sessionId: string,
  period: ResolvedPeriod,
  syncedAt: number | null,
): TreeView {
  const rows = sessionRows(store)
  if (!rows.some((row) => row.id === sessionId)) {
    throw new StoreError(`No session has the ID "${sessionId}" in OpenCode's data.`)
  }
  const parents = new Map(rows.map((row) => [row.id, row.parentId]))
  const root = rootOf(sessionId, parents)
  const window = { from: period.from, to: period.to }
  const sums = new Map(sessionSums(store, window).map((sum) => [sum.id, sum]))
  const byId = new Map(rows.map((row) => [row.id, row]))
  const ids = sessionTree(
    [...rows].sort(byCreatedThenId).map((row) => ({ id: row.id, parent_id: row.parentId })),
    root,
  )
  return {
    period,
    root,
    rootProject: byId.get(root)?.project ?? null,
    members: ids.map((id) => ({
      id,
      parentId: byId.get(id)?.parentId ?? null,
      sum: sums.get(id),
    })),
    requests: memberRequests(store, ids, window),
    work: memberWork(store, ids, window),
    events: memberEvents(store, ids, window),
    syncedAt,
  }
}

/**
 * `session <id>` shows the whole session tree that holds the given session: its root and every
 * subagent, one row each, in tree order. The default period is the whole history, as the plugin's
 * session view, and every member is listed unless `--limit` is given. A session ID the store does
 * not hold is an error, not an empty tree. `--timeline` lists the tree's entries in time order.
 */
export async function executeSession(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseSessionArgs(args)
  const { config, store } = openCommandStore(parsed, now, env)
  let view: TreeView
  try {
    view = inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      return readTree(store, parsed.id, period, readMeta(store)?.syncedAt ?? null)
    })
  } finally {
    store.close()
  }
  const { period } = view
  const memberIds = view.members.map((member) => member.id)
  const calls = liveToolCalls(config.path, memberIds, { from: period.from, to: period.to })
  if (parsed.timeline) {
    return timelineStdout({
      id: parsed.id,
      json: parsed.json,
      limit: parsed.limit,
      view,
      work: view.work,
      events: view.events,
      sourcePath: config.path,
      calls,
    })
  }
  const details = memberDetails(memberIds, view.requests, view.events, calls)
  const shown = keepMembers(view.members, parsed.limit, new Set([view.root, parsed.id]))
  const titles = liveTitles(config.path, memberIds)
  const totals = membersTotals(view.members, details)
  const compaction = compactionsOf(view.events)
  const syncedAt = view.syncedAt === null ? null : new Date(view.syncedAt).toISOString()
  const truncated = view.members.length > shown.length
  const rootTitle = titles.get(view.root) || view.root
  const render = { view, titles, details, shown, totals, compaction, syncedAt, truncated }
  if (parsed.json) {
    return treeJson({ ...render, parsed })
  }
  return treeText({ ...render, rootTitle })
}

/** Formats a tool run time, or a dash when there is none. */
const fmtTool = (ms: number) => (ms === 0 ? "–" : elapsed(ms))

type TreeRender = {
  view: TreeView
  titles: Map<string, string>
  details: ReturnType<typeof memberDetails>
  shown: Array<Member>
  totals: ReturnType<typeof membersTotals>
  compaction: ReturnType<typeof compactionsOf>
  syncedAt: string | null
  truncated: boolean
}

/**
 * The `session --json` report: the version 1 fields, then the additive ones. Compactions are given
 * once, in the top-level `compaction` block, outside the totals.
 */
function treeJson(r: TreeRender & { parsed: SessionArgs }): { stdout: string; exitCode: number } {
  const { view, titles, details, shown, totals, compaction, syncedAt, truncated, parsed } = r
  const { period } = view
  const report = {
    schemaVersion: SCHEMA_VERSION,
    requested: parsed.id,
    root: { id: view.root, title: titles.get(view.root) || null, project: view.rootProject },
    period: {
      from: period.fromDate,
      to: period.toDate,
      timeZone: period.timeZone,
      kind: period.kind,
    },
    syncedAt,
    totals,
    compaction: {
      count: compaction.count,
      recordedUsd: compaction.recordedUsd,
      tokens: compaction.tokens,
    },
    sessions: shown.map((member) => {
      const detail = details.get(member.id)
      return {
        id: member.id,
        parentId: member.parentId,
        title: titles.get(member.id) || null,
        requests: member.sum?.requests ?? 0,
        tokens: member.sum?.tokens ?? 0,
        recordedUsd: member.sum?.cost ?? 0,
        resentTokens: member.sum?.resent ?? 0,
        misses: member.sum?.misses ?? 0,
        lastActive: isoOrNull(member.sum?.last ?? 0),
        agent: detail?.agent ?? null,
        models: detail?.models ?? [],
        start: isoOrNull(member.sum?.started ?? 0),
        end: isoOrNull(member.sum?.ended ?? 0),
        unpriced: member.sum?.unpriced ?? 0,
        toolMs: detail?.toolMs ?? 0,
        questionMs: detail?.questionMs ?? 0,
        compactions: detail?.compactions ?? 0,
      }
    }),
    truncated,
  }
  return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
}

/**
 * The text report: a header, one table row per session, then the totals that sit outside the
 * usage figures, and notes. The added totals go below the table, as the usage reports do.
 */
function treeText(r: TreeRender & { rootTitle: string }): { stdout: string; exitCode: number } {
  const { view, titles, details, shown, totals, compaction, syncedAt, truncated, rootTitle } = r
  const { period } = view
  const lines = [
    `Session tree ${rootTitle} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${syncedText(syncedAt)}`,
    `Sessions ${totals.sessions.toLocaleString()} · Requests ${totals.requests.toLocaleString()} · Tokens ${totals.tokens.toLocaleString()} · Recorded USD: ${formatRecordedUsd(totals.recordedUsd)} · Re-sent ${totals.resentTokens.toLocaleString()} tokens`,
    "",
    [
      "ID",
      "Parent",
      "Title",
      "Requests",
      "Tokens",
      "Recorded USD",
      "Re-sent tokens",
      "Misses",
      "Last active",
      "Agent",
      "Models",
      "Start",
      "End",
      "Unpriced",
      "Tool time",
      "Question wait",
      "Compactions",
    ].join("\t"),
    ...shown.map((member) => {
      const sum = member.sum
      const detail = details.get(member.id)
      return [
        member.id,
        member.parentId ?? "",
        titles.get(member.id) || "(no title)",
        (sum?.requests ?? 0).toLocaleString(),
        (sum?.tokens ?? 0).toLocaleString(),
        formatRecordedUsd(sum?.cost ?? 0),
        (sum?.resent ?? 0).toLocaleString(),
        (sum?.misses ?? 0).toLocaleString(),
        sum ? localDate(sum.last, period.timeZone) : "",
        detail?.agent ?? "",
        (detail?.models ?? []).join(", "),
        sum ? localDate(sum.started, period.timeZone) : "",
        sum ? localDate(sum.ended, period.timeZone) : "",
        (sum?.unpriced ?? 0).toLocaleString(),
        fmtTool(detail?.toolMs ?? 0),
        fmtTool(detail?.questionMs ?? 0),
        (detail?.compactions ?? 0).toLocaleString(),
      ].join("\t")
    }),
  ]
  if (truncated) {
    lines.push(
      "",
      `Note: Showing ${shown.length} of ${view.members.length} sessions. Use --limit to see more.`,
    )
  }
  lines.push(
    "",
    `Unpriced requests ${totals.unpriced.toLocaleString()} · Tool time ${fmtTool(totals.toolMs)} · Question wait ${fmtTool(totals.questionMs)}`,
    `Compactions ${compaction.count.toLocaleString()}: ${formatRecordedUsd(compaction.recordedUsd)} recorded, outside the totals`,
  )
  return { stdout: `${lines.join("\n")}\n`, exitCode: 0 }
}
