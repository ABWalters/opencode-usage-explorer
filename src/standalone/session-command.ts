import { readMeta } from "../server/db/store/schema.ts"
import { firstCreated } from "../server/db/store/query.ts"
import { sessionRows, sessionSums } from "../server/db/store/usage-query.ts"
import { sessionTree } from "../server/db/readers/tree.ts"
import { localDate, rootOf } from "../model/usage-groups.ts"
import type { SessionRow, SessionSum } from "../model/usage-groups.ts"
import { StoreError } from "../server/db/store/sync.ts"
import type { ResolvedPeriod } from "./period.ts"
import { inSnapshot, liveTitles, openCommandStore, storePeriod } from "./store-read.ts"
import { parseSessionArgs } from "./usage-args.ts"
import { formatRecordedUsd } from "./usd.ts"
import { isoOrNull, syncedText } from "./sessions-command.ts"

/** The `session --json` schema, versioned from 1 with the other phase 2 reports. */
const SCHEMA_VERSION = 1

type Member = { id: string; parentId: string | null; sum: SessionSum | undefined }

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

/**
 * `session <id>` shows the whole session tree that holds the given session: its root and every
 * subagent, one row each, in tree order. The default period is the whole history, as the plugin's
 * session view, and every member is listed unless `--limit` is given. A session ID the store does
 * not hold is an error, not an empty tree.
 */
export async function executeSession(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseSessionArgs(args)
  const { config, store } = openCommandStore(parsed, now, env)
  let view: {
    period: ResolvedPeriod
    root: string
    rootProject: string | null
    members: Array<Member>
    syncedAt: number | null
  }
  try {
    view = inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      const rows = sessionRows(store)
      if (!rows.some((row) => row.id === parsed.id)) {
        throw new StoreError(`No session has the ID "${parsed.id}" in OpenCode's data.`)
      }
      const parents = new Map(rows.map((row) => [row.id, row.parentId]))
      const root = rootOf(parsed.id, parents)
      const sums = new Map(
        sessionSums(store, { from: period.from, to: period.to }).map((sum) => [sum.id, sum]),
      )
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
        syncedAt: readMeta(store)?.syncedAt ?? null,
      }
    })
  } finally {
    store.close()
  }
  const { period } = view
  const shown = keepMembers(view.members, parsed.limit, new Set([view.root, parsed.id]))
  const titles = liveTitles(
    config.path,
    view.members.map((member) => member.id),
  )
  const totals = membersTotals(view.members)
  const syncedAt = view.syncedAt === null ? null : new Date(view.syncedAt).toISOString()
  const truncated = view.members.length > shown.length
  const rootTitle = titles.get(view.root) || view.root
  if (parsed.json) {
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
      sessions: shown.map((member) => ({
        id: member.id,
        parentId: member.parentId,
        title: titles.get(member.id) || null,
        requests: member.sum?.requests ?? 0,
        tokens: member.sum?.tokens ?? 0,
        recordedUsd: member.sum?.cost ?? 0,
        resentTokens: member.sum?.resent ?? 0,
        misses: member.sum?.misses ?? 0,
        lastActive: isoOrNull(member.sum?.last ?? 0),
      })),
      truncated,
    }
    return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
  }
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
    ].join("\t"),
    ...shown.map((member) => {
      const sum = member.sum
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
      ].join("\t")
    }),
  ]
  if (truncated) {
    lines.push(
      "",
      `Note: Showing ${shown.length} of ${view.members.length} sessions. Use --limit to see more.`,
    )
  }
  return { stdout: `${lines.join("\n")}\n`, exitCode: 0 }
}

/** Totals over every session in the tree, including ones with no usage in the period. */
function membersTotals(members: Array<Member>) {
  return members.reduce(
    (total, { sum }) => ({
      sessions: total.sessions + 1,
      requests: total.requests + (sum?.requests ?? 0),
      tokens: total.tokens + (sum?.tokens ?? 0),
      recordedUsd: total.recordedUsd + (sum?.cost ?? 0),
      resentTokens: total.resentTokens + (sum?.resent ?? 0),
      misses: total.misses + (sum?.misses ?? 0),
    }),
    { sessions: 0, requests: 0, tokens: 0, recordedUsd: 0, resentTokens: 0, misses: 0 },
  )
}
