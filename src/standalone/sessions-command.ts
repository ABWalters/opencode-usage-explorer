import { readMeta } from "../server/db/store/schema.ts"
import { firstCreated } from "../server/db/store/query.ts"
import { compactionTotals, treesIn } from "../server/db/store/usage-query.ts"
import { compactionJson, localDate } from "../model/usage-groups.ts"
import type { CompactionSum, TreeSum } from "../model/usage-groups.ts"
import type { ResolvedPeriod } from "./period.ts"
import { inSnapshot, liveTitles, openCommandStore, storePeriod } from "./store-read.ts"
import { parseSessionsArgs } from "./usage-args.ts"
import type { SessionSort } from "./usage-args.ts"
import { formatRecordedUsd } from "./usd.ts"

/** The `sessions --json` schema. Its fields are new in phase 2 and are versioned from 1. */
const SCHEMA_VERSION = 1

/** Each sort puts the largest first, then breaks ties by tokens, then by ID. */
const ORDER: Record<SessionSort, (a: TreeSum, b: TreeSum) => number> = {
  cost: (a, b) => b.cost - a.cost || b.tokens - a.tokens,
  tokens: (a, b) => b.tokens - a.tokens,
  resent: (a, b) => b.resent - a.resent || b.tokens - a.tokens,
}

/** The session trees with usage in the period, in the chosen order. */
function sortTrees(trees: Array<TreeSum>, sort: SessionSort): Array<TreeSum> {
  return [...trees].sort(
    (a, b) => ORDER[sort](a, b) || (a.root < b.root ? -1 : a.root > b.root ? 1 : 0),
  )
}

/** Totals over every tree, not only the printed rows. */
function totalsOfTrees(trees: Array<TreeSum>) {
  return trees.reduce(
    (total, tree) => ({
      trees: total.trees + 1,
      requests: total.requests + tree.requests,
      tokens: total.tokens + tree.tokens,
      recordedUsd: total.recordedUsd + tree.cost,
      resentTokens: total.resentTokens + tree.resent,
      misses: total.misses + tree.misses,
      unpriced: total.unpriced + tree.unpriced,
    }),
    { trees: 0, requests: 0, tokens: 0, recordedUsd: 0, resentTokens: 0, misses: 0, unpriced: 0 },
  )
}

/** A time as ISO text, or null when there is none (a session with no usage in the period). */
export const isoOrNull = (ms: number) => (ms === 0 ? null : new Date(ms).toISOString())

/**
 * `sessions` lists session trees (a root and its subagents) by cost, tokens or re-sent tokens over
 * any period. Titles are read live; the project path is the one the store kept.
 */
export async function executeSessions(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseSessionsArgs(args)
  const { config, store } = openCommandStore(parsed, now, env)
  let snapshot: {
    period: ResolvedPeriod
    trees: Array<TreeSum>
    compaction: CompactionSum
    syncedAt: number | null
  }
  try {
    snapshot = inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      const window = { from: period.from, to: period.to }
      return {
        period,
        trees: treesIn(store, window),
        compaction: compactionTotals(store, window),
        syncedAt: readMeta(store)?.syncedAt ?? null,
      }
    })
  } finally {
    store.close()
  }
  const { period } = snapshot
  const trees = sortTrees(snapshot.trees, parsed.sort)
  const shown = trees.slice(0, parsed.limit)
  const titles = liveTitles(
    config.path,
    shown.map((tree) => tree.root),
  )
  const totals = totalsOfTrees(trees)
  const syncedAt = snapshot.syncedAt === null ? null : new Date(snapshot.syncedAt).toISOString()
  const truncated = trees.length > shown.length
  if (parsed.json) {
    const report = {
      schemaVersion: SCHEMA_VERSION,
      sort: parsed.sort,
      period: {
        from: period.fromDate,
        to: period.toDate,
        timeZone: period.timeZone,
        kind: period.kind,
      },
      syncedAt,
      totals,
      // Compactions are outside the totals: their recorded cost is shown apart.
      compaction: compactionJson(snapshot.compaction),
      sessions: shown.map((tree) => ({
        id: tree.root,
        title: titles.get(tree.root) || null,
        project: tree.project,
        requests: tree.requests,
        tokens: tree.tokens,
        recordedUsd: tree.cost,
        resentTokens: tree.resent,
        misses: tree.misses,
        lastActive: isoOrNull(tree.last),
        unpriced: tree.unpriced,
      })),
      truncated,
    }
    return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
  }
  const lines = [
    `Session trees by ${parsed.sort} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${syncedText(syncedAt)}`,
    `Trees ${totals.trees.toLocaleString()} · Requests ${totals.requests.toLocaleString()} · Tokens ${totals.tokens.toLocaleString()} · Recorded USD: ${formatRecordedUsd(totals.recordedUsd)} · Re-sent ${totals.resentTokens.toLocaleString()} tokens`,
    "",
    [
      "ID",
      "Title",
      "Project",
      "Requests",
      "Tokens",
      "Recorded USD",
      "Re-sent tokens",
      "Misses",
      "Last active",
      "Unpriced",
    ].join("\t"),
    ...shown.map((tree) =>
      [
        tree.root,
        titles.get(tree.root) || "(no title)",
        tree.project ?? "unknown",
        tree.requests.toLocaleString(),
        tree.tokens.toLocaleString(),
        formatRecordedUsd(tree.cost),
        tree.resent.toLocaleString(),
        tree.misses.toLocaleString(),
        tree.last === 0 ? "" : localDate(tree.last, period.timeZone),
        tree.unpriced.toLocaleString(),
      ].join("\t"),
    ),
  ]
  lines.push(
    "",
    `Unpriced requests ${totals.unpriced.toLocaleString()}`,
    `Compactions ${snapshot.compaction.count.toLocaleString()}: ${formatRecordedUsd(snapshot.compaction.cost)} recorded, outside the totals`,
  )
  if (trees.length === 0) {
    lines.push("", "Note: No requests in this period.")
  }
  if (truncated) {
    lines.push(
      "",
      `Note: Showing ${shown.length} of ${trees.length} session trees. Use --limit to see more.`,
    )
  }
  return { stdout: `${lines.join("\n")}\n`, exitCode: 0 }
}

export function syncedText(syncedAt: string | null): string {
  return syncedAt === null ? "not synced" : `synced ${syncedAt}`
}
