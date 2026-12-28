import { readMeta } from "../server/db/store/schema.ts"
import { firstCreated } from "../server/db/store/query.ts"
import {
  compactionTotals,
  excludedTempSessions,
  sessionRows,
  treesIn,
} from "../server/db/store/usage-query.ts"
import { compactionJson, localDate, rootOf } from "../model/usage-groups.ts"
import type { CompactionSum, TreeSum } from "../model/usage-groups.ts"
import { elapsed } from "../model/duration.ts"
import { localTimeAt } from "../model/zone.ts"
import type { ResolvedPeriod } from "./period.ts"
import { assertPriceAsMatched, priceAsJson, priceAsNote, unmatchedPriceAs } from "./price-as.ts"
import {
  inSnapshot,
  liveTitles,
  liveToolCalls,
  openCommandStore,
  storePeriod,
} from "./store-read.ts"
import { parseSessionsArgs } from "./usage-args.ts"
import type { SessionSort } from "./usage-args.ts"
import type { Config } from "../server/options.ts"
import { PARTIAL_NOTE, compactionCostText, formatRecordedOrDash } from "./usd.ts"
import { activityOf, workRowsOf } from "./tree-activity.ts"
import type { Activity } from "./tree-activity.ts"
import { coverageOf, estimateText, withEstimator } from "./api-estimates.ts"
import type { ApiEstimate, EstimateDeps } from "./api-estimates.ts"
import type { MemberEvent, MemberWork } from "../server/db/store/session-query.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"

/** The `sessions --json` schema. Its fields are new in phase 2 and are versioned from 1. */
const SCHEMA_VERSION = 1

/** A tree with its activity: when it started and ended, its busy and tool time. */
type TreeRow = TreeSum & Activity

/**
 * Each sort puts the largest or latest first. Ties break by tokens, then by ID, so the order never
 * depends on the store's row order.
 */
const ORDER: Record<SessionSort, (a: TreeRow, b: TreeRow) => number> = {
  cost: (a, b) => b.cost - a.cost || b.tokens - a.tokens,
  tokens: (a, b) => b.tokens - a.tokens,
  resent: (a, b) => b.resent - a.resent || b.tokens - a.tokens,
  start: (a, b) => b.startedAt - a.startedAt || b.tokens - a.tokens,
  end: (a, b) => b.endedAt - a.endedAt || b.tokens - a.tokens,
  busy: (a, b) => b.busyMs - a.busyMs || b.tokens - a.tokens,
  tool: (a, b) => b.toolRunMs - a.toolRunMs || b.tokens - a.tokens,
}

/** The trees in the chosen order, with the root ID as the last tie-break. */
function sortTrees(trees: Array<TreeRow>, sort: SessionSort): Array<TreeRow> {
  return [...trees].sort(
    (a, b) => ORDER[sort](a, b) || (a.root < b.root ? -1 : a.root > b.root ? 1 : 0),
  )
}

/** Totals over every tree, not only the printed rows. */
function totalsOfTrees(trees: Array<TreeRow>) {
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
 * The warning for a cost sort that cannot rank: when most trees have no recorded cost, their order
 * is only the tie-break. Undefined when the order means something.
 */
function costSortWarning(trees: Array<TreeRow>): string | undefined {
  const unknown = trees.filter((tree) => tree.cost === 0 && tree.unpriced > 0).length
  if (trees.length === 0 || unknown * 2 <= trees.length) {
    return undefined
  }
  return `Sorting by cost does not rank ${unknown} of ${trees.length} trees: they have no recorded cost. Their order falls to tokens. Use --api-pricing for an estimate, or sort by tokens.`
}

/**
 * `sessions` lists session trees (a root and its subagents) by cost, tokens, re-sent tokens, start,
 * end, busy time or tool time over any period. Titles are read live; the project path is the one the
 * store kept. `--api-pricing` adds an estimate per tree for the trees printed.
 */
export async function executeSessions(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
  deps: EstimateDeps = {},
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseSessionsArgs(args)
  const { config, store } = openCommandStore(parsed, now, env)
  let snapshot: {
    period: ResolvedPeriod
    trees: Array<TreeSum>
    compaction: CompactionSum
    syncedAt: number | null
    rootBySession: Map<string, string>
    work: Array<MemberWork>
    events: Array<MemberEvent>
    excludedTemp: number
    unmatchedPriceAs: Array<string>
  }
  try {
    snapshot = inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      const window = { from: period.from, to: period.to, excludeTemp: !parsed.includeTemp }
      const trees = treesIn(store, window)
      const rows = sessionRows(store)
      const parents = new Map(rows.map((row) => [row.id, row.parentId]))
      const roots = new Set(trees.map((tree) => tree.root))
      const rootBySession = new Map<string, string>()
      for (const row of rows) {
        const root = rootOf(row.id, parents)
        if (roots.has(root)) {
          rootBySession.set(row.id, root)
        }
      }
      const { work, events } = workRowsOf(store, [...rootBySession.keys()], window)
      return {
        period,
        trees,
        compaction: compactionTotals(store, window),
        syncedAt: readMeta(store)?.syncedAt ?? null,
        rootBySession,
        work,
        events,
        excludedTemp: parsed.includeTemp
          ? 0
          : excludedTempSessions(store, { from: period.from, to: period.to }),
        unmatchedPriceAs: unmatchedPriceAs(store, parsed.priceAs, period),
      }
    })
  } finally {
    store.close()
  }
  assertPriceAsMatched(snapshot.unmatchedPriceAs)
  const { period } = snapshot
  const range = { from: period.from, to: period.to }
  const calls = liveToolCalls(config.path, [...snapshot.rootBySession.keys()], range)
  const rows = treeRows(snapshot, calls, range)
  // A cost sort with `--api-pricing` ranks by recorded cost plus the estimate, so every tree is
  // priced first. Other sorts only need the printed rows.
  const byEstimate = parsed.apiPricing && parsed.sort === "cost"
  const ranked = byEstimate ? rows : sortTrees(rows, parsed.sort)
  const estimates = parsed.apiPricing
    ? await estimateTrees(
        config,
        deps,
        byEstimate ? rows : ranked.slice(0, parsed.limit),
        range,
        !parsed.includeTemp,
        parsed.priceAs,
      )
    : undefined
  const trees = byEstimate && estimates ? sortByEstimate(rows, estimates.byRoot) : ranked
  const shown = trees.slice(0, parsed.limit)
  const titles = liveTitles(
    config.path,
    shown.map((tree) => tree.root),
  )
  const totals = totalsOfTrees(trees)
  // Only a cost sort by recorded cost is judged by it, so only that sort can be meaningless.
  const notes = [parsed.sort === "cost" && !byEstimate ? costSortWarning(trees) : undefined].filter(
    (note): note is string => note !== undefined,
  )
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
      totals: {
        ...totals,
        ...(estimates
          ? { apiUsd: estimates.total.usd ?? null, apiCoverage: coverageOf(estimates.total) }
          : {}),
      },
      // Compactions are outside the totals: their recorded cost is shown apart.
      compaction: compactionJson(snapshot.compaction),
      includeTemp: parsed.includeTemp,
      excluded: { temporaryDirectory: snapshot.excludedTemp },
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
        startedAt: isoOrNull(tree.startedAt),
        endedAt: isoOrNull(tree.endedAt),
        busyMs: tree.busyMs,
        toolMs: tree.toolRunMs,
        ...(estimates ? treeEstimateJson(estimates.byRoot.get(tree.root)) : {}),
      })),
      ...(parsed.priceAs.length > 0 ? { priceAs: priceAsJson(parsed.priceAs) } : {}),
      notes,
      truncated,
    }
    return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
  }
  const lines = [
    `Session trees by ${byEstimate ? "recorded cost + API-price estimate" : parsed.sort} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${syncedText(syncedAt)}`,
    `Trees ${totals.trees.toLocaleString()} · Requests ${totals.requests.toLocaleString()} · Tokens ${totals.tokens.toLocaleString()} · Recorded USD: ${formatRecordedOrDash(totals.recordedUsd, totals.unpriced)} · Re-sent ${totals.resentTokens.toLocaleString()} tokens`,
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
      "Start",
      "End",
      "Busy",
      "Tool time",
      ...(estimates ? ["API-price USD"] : []),
    ].join("\t"),
    ...shown.map((tree) =>
      [
        tree.root,
        titles.get(tree.root) || "(no title)",
        tree.project ?? "unknown",
        tree.requests.toLocaleString(),
        tree.tokens.toLocaleString(),
        formatRecordedOrDash(tree.cost, tree.unpriced),
        tree.resent.toLocaleString(),
        tree.misses.toLocaleString(),
        tree.last === 0 ? "" : localDate(tree.last, period.timeZone),
        tree.unpriced.toLocaleString(),
        whenText(tree.startedAt, period.timeZone),
        whenText(tree.endedAt, period.timeZone),
        elapsed(tree.busyMs),
        elapsed(tree.toolRunMs),
        ...(estimates ? [estimateText(estimates.byRoot.get(tree.root))] : []),
      ].join("\t"),
    ),
  ]
  lines.push(
    "",
    `Unpriced requests ${totals.unpriced.toLocaleString()}`,
    `Compactions ${snapshot.compaction.count.toLocaleString()}: ${compactionCostText(snapshot.compaction.cost, snapshot.compaction.count)} recorded, outside the totals`,
  )
  if (estimates) {
    lines.push(`API-price estimate: ${estimateText(estimates.total)} for the whole period`)
  }
  const note = estimates ? priceAsNote(parsed.priceAs) : undefined
  if (note !== undefined) {
    lines.push(note)
  }
  if (snapshot.excludedTemp > 0) {
    lines.push(
      "",
      `Excluded: ${snapshot.excludedTemp.toLocaleString()} ${snapshot.excludedTemp === 1 ? "session" : "sessions"} in system temp directories (--include-temp counts them)`,
    )
  }
  if (trees.length === 0) {
    lines.push("", "Note: No requests in this period.")
  }
  if (anyPartial(shown, estimates)) {
    lines.push("", `Note: ${PARTIAL_NOTE}`)
  }
  for (const note of notes) {
    lines.push("", `Note: ${note}`)
  }
  if (truncated) {
    lines.push(
      "",
      `Note: Showing ${shown.length} of ${trees.length} session trees. Use --limit to see more.`,
    )
  }
  return { stdout: `${lines.join("\n")}\n`, exitCode: 0 }
}

/**
 * The trees ranked by recorded cost plus their API-price estimate, largest first. A request that
 * is in both figures counts twice, so the sum is an upper bound on what the tree cost; the spec
 * records this. Ties go to tokens, then to the root ID.
 */
function sortByEstimate(trees: Array<TreeRow>, byRoot: Map<string, ApiEstimate>): Array<TreeRow> {
  const total = (tree: TreeRow) => tree.cost + (byRoot.get(tree.root)?.usd ?? 0)
  return [...trees].sort(
    (a, b) =>
      total(b) - total(a) ||
      b.tokens - a.tokens ||
      (a.root < b.root ? -1 : a.root > b.root ? 1 : 0),
  )
}

/** The trees with their activity: each tree's rows and calls, grouped by its root, inside the period. */
function treeRows(
  snapshot: {
    trees: Array<TreeSum>
    rootBySession: Map<string, string>
    work: Array<MemberWork>
    events: Array<MemberEvent>
  },
  calls: Array<SessionToolCall>,
  window: { from: number; to: number },
): Array<TreeRow> {
  const bucket = new Map<
    string,
    { work: Array<MemberWork>; events: Array<MemberEvent>; calls: Array<SessionToolCall> }
  >()
  const of = (root: string) => {
    const found = bucket.get(root) ?? { work: [], events: [], calls: [] }
    bucket.set(root, found)
    return found
  }
  for (const row of snapshot.work) {
    of(snapshot.rootBySession.get(row.session_id) ?? "").work.push(row)
  }
  for (const event of snapshot.events) {
    of(snapshot.rootBySession.get(event.session_id) ?? "").events.push(event)
  }
  for (const call of calls) {
    of(snapshot.rootBySession.get(call.session) ?? "").calls.push(call)
  }
  return snapshot.trees.map((tree) => {
    const own = bucket.get(tree.root)
    return {
      ...tree,
      ...activityOf(own?.work ?? [], own?.events ?? [], own?.calls ?? [], window),
    }
  })
}

/**
 * Estimates for the given trees, and for the whole period, read in one reader. The config's own
 * pricing switch is on for these reads (see `withEstimator`). `--price-as` rides on each request.
 */
async function estimateTrees(
  config: Config,
  deps: EstimateDeps,
  trees: Array<TreeRow>,
  window: { from: number; to: number },
  excludeTemp: boolean,
  priceAs: Array<string>,
): Promise<{ byRoot: Map<string, ApiEstimate>; total: ApiEstimate }> {
  const priced = priceAs.length > 0 ? { priceAs } : {}
  return withEstimator(config, deps, async (estimate) => {
    const byRoot = new Map<string, ApiEstimate>()
    for (const tree of trees) {
      byRoot.set(
        tree.root,
        await estimate({ scope: "session", rootId: tree.root, window, excludeTemp, ...priced }),
      )
    }
    return {
      byRoot,
      total: await estimate({ scope: "range", window, excludeTemp, ...priced }),
    }
  })
}

/** The estimate fields of a tree's JSON row: its USD (null when unknown) and its coverage. */
function treeEstimateJson(estimate: ApiEstimate | undefined) {
  return {
    apiUsd: estimate?.usd ?? null,
    apiCoverage: estimate === undefined ? null : coverageOf(estimate),
  }
}

/** Whether a printed row has a figure that leaves out some requests. */
function anyPartial(
  rows: Array<TreeRow>,
  estimates: { byRoot: Map<string, ApiEstimate>; total: ApiEstimate } | undefined,
): boolean {
  const recorded = rows.some((row) => row.cost > 0 && row.unpriced > 0)
  const estimated = [
    ...(estimates?.byRoot.values() ?? []),
    ...(estimates ? [estimates.total] : []),
  ].some((estimate) => estimate.usd !== undefined && estimate.unpriced + estimate.unknownRoute > 0)
  return recorded || estimated
}

/** A local date and time, or an empty cell for a tree with no requests in the period. */
const whenText = (ms: number, timeZone: string) => {
  if (ms === 0) {
    return ""
  }
  const { date, time } = localTimeAt(ms, timeZone)
  return `${date} ${time}`
}

export function syncedText(syncedAt: string | null): string {
  return syncedAt === null ? "not synced" : `synced ${syncedAt}`
}
