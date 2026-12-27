import { resolveConfig } from "../server/options.ts"
import type { Config } from "../server/options.ts"
import { readMeta } from "../server/db/store/schema.ts"
import { firstCreated } from "../server/db/store/query.ts"
import { compactionTotals, groupsBy } from "../server/db/store/usage-query.ts"
import { compactionJson } from "../model/usage-groups.ts"
import type { CompactionSum, UsageGroup } from "../model/usage-groups.ts"
import { compareBlock } from "../model/compare.ts"
import { databaseOption } from "./database-option.ts"
import { resolveComparison } from "./compare-period.ts"
import type { Comparison } from "./compare-period.ts"
import { compareLines } from "./compare-text.ts"
import { compareView } from "./compare-view.ts"
import type { ResolvedPeriod } from "./period.ts"
import { inSnapshot, liveTitles, openForRead, storePeriod } from "./store-read.ts"
import { parseUsageArgs } from "./usage-args.ts"
import type { UsageGroupBy } from "./usage-args.ts"
import { usageSpecs } from "./usage-compare.ts"
import type { SideEstimates, UsageSide } from "./usage-compare.ts"
import { formatRecordedOrDash, formatRecordedUsd } from "./usd.ts"
import { groupRequest, withEstimator } from "./api-estimates.ts"
import type { ApiEstimate } from "./api-estimates.ts"

/** Compare periods have no 30-day limit: the store answers any range, as `usage` always does. */
const ANY_RANGE = Number.POSITIVE_INFINITY

/** The `usage --json` schema. Version 1 fields keep their names and meaning. */
const SCHEMA_VERSION = 1

/** Groupings that have an API-price estimate per group (see `groupRequest`). */
const ESTIMATED: ReadonlySet<UsageGroupBy> = new Set<UsageGroupBy>(["model", "agent", "tree"])

const HEADINGS: Record<UsageGroupBy, string> = {
  model: "Model",
  agent: "Agent",
  tree: "Session tree",
  project: "Project",
  day: "Day",
  week: "Week (from Monday)",
  month: "Month",
}

type Row = { key: string; name: string; tokens: number; recordedUsd: number; unpriced: number }

/** The whole-period estimate as the JSON reports it: `status` says whether any request was priced. */
type ApiPricingJson = {
  status: "available" | "unavailable"
  estimateUsd?: number
  coverage: { priced: number; unpriced: number; unknownRoute: number }
}

/**
 * `usage` answers from the store for any period, refreshed first unless `--no-sync`. Titles are
 * read live for session groups. `--api-pricing` stays a live read of OpenCode's database over the
 * same periods: its prices need the credential route, which the store does not keep.
 */
export async function executeUsage(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseUsageArgs(args)
  // Check the period and the comparison before any refresh, so a bad one fails with exit 2 and
  // writes nothing. A comparison's start is only known from the store, so it is checked again below.
  const checked = storePeriod(parsed.period, undefined, now)
  if (parsed.vs !== undefined) {
    resolveComparison(checked, parsed.vs, ANY_RANGE, now)
  }
  const config = resolveConfig({
    ...(databaseOption(parsed.database) ? { database: databaseOption(parsed.database) } : {}),
    fillApiPricing: parsed.apiPricing,
  })
  const store = openForRead({ sourcePath: config.path, now, noSync: parsed.noSync, env })
  let snapshot: {
    period: ResolvedPeriod
    comparison: Comparison | undefined
    groups: Array<UsageGroup>
    comparedGroups: Array<UsageGroup> | undefined
    compaction: CompactionSum
    syncedAt: number | null
  }
  try {
    // Both periods are read in one snapshot, so a refresh cannot split the two figures.
    snapshot = inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      const comparison =
        parsed.vs === undefined ? undefined : resolveComparison(period, parsed.vs, ANY_RANGE, now)
      const groupsOf = (range: ResolvedPeriod) =>
        groupsBy(store, parsed.groupBy, { from: range.from, to: range.to }, range.timeZone)
      return {
        period,
        comparison,
        groups: groupsOf(period),
        comparedGroups: comparison === undefined ? undefined : groupsOf(comparison.b),
        compaction: compactionTotals(store, { from: period.from, to: period.to }),
        syncedAt: readMeta(store)?.syncedAt ?? null,
      }
    })
  } finally {
    store.close()
  }
  const { period } = snapshot
  const estimates = parsed.apiPricing
    ? await readEstimates(config, parsed.groupBy, period, snapshot.groups)
    : undefined
  const comparedEstimates =
    parsed.apiPricing && snapshot.comparison && snapshot.comparedGroups
      ? await readEstimates(config, parsed.groupBy, snapshot.comparison.b, snapshot.comparedGroups)
      : undefined
  const titleKeys = [...snapshot.groups, ...(snapshot.comparedGroups ?? [])]
  const titles =
    parsed.groupBy === "tree"
      ? liveTitles(
          config.path,
          titleKeys.map((group) => group.key),
        )
      : new Map<string, string>()
  const compare =
    snapshot.comparison && snapshot.comparedGroups
      ? compareView(
          snapshot.comparison,
          usageSpecs(parsed.groupBy, HEADINGS[parsed.groupBy], parsed.apiPricing),
          { groups: snapshot.groups, names: titles, estimates } satisfies UsageSide,
          {
            groups: snapshot.comparedGroups,
            names: titles,
            estimates: comparedEstimates,
          } satisfies UsageSide,
        )
      : undefined
  const rows: Array<Row> = snapshot.groups.map((group) => ({
    key: group.key,
    name: titles.get(group.key) || group.key,
    tokens: group.tokens,
    recordedUsd: group.cost,
    unpriced: group.unpriced,
  }))
  const totals = {
    tokens: rows.reduce((sum, row) => sum + row.tokens, 0),
    recordedUsd: rows.reduce((sum, row) => sum + row.recordedUsd, 0),
    unpriced: rows.reduce((sum, row) => sum + row.unpriced, 0),
  }
  const syncedAt = snapshot.syncedAt === null ? null : new Date(snapshot.syncedAt).toISOString()
  if (parsed.json) {
    const report = {
      schemaVersion: SCHEMA_VERSION,
      groupBy: parsed.groupBy,
      period: {
        from: period.fromDate,
        to: period.toDate,
        timeZone: period.timeZone,
        kind: period.kind,
      },
      totals,
      groups: rows.map(({ key, name, tokens, recordedUsd, unpriced }) => {
        const estimate = estimates?.byKey.get(key)
        return {
          key,
          name,
          tokens,
          recordedUsd,
          unpriced,
          // Added with --api-pricing for the groupings that have an estimate; null when unpriced.
          ...(estimate ? { apiUsd: estimate.usd ?? null } : {}),
        }
      }),
      // Compactions are outside the totals and the groups: their recorded cost is shown apart.
      compaction: compactionJson(snapshot.compaction),
      syncedAt,
      ...(estimates ? { apiPricing: apiPricingJson(estimates.total) } : {}),
      // Added only with --vs, so the fields above keep period A alone.
      ...(compare
        ? {
            compare: compareBlock(
              compare.head,
              compare.sections,
              unpricedNotes(estimates, comparedEstimates),
            ),
          }
        : {}),
    }
    return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
  }
  if (compare) {
    const lines = compareLines({
      heading: [`Usage compare by ${parsed.groupBy}`],
      head: compare.head,
      parts: compare.parts,
      limit: parsed.limit,
      notes: unpricedNotes(estimates, comparedEstimates),
    })
    return { stdout: `${lines.join("\n")}\n`, exitCode: 0 }
  }
  return {
    stdout: textUsage({
      groupBy: parsed.groupBy,
      period,
      syncedAt,
      totals,
      rows,
      limit: parsed.limit,
      estimates,
      compaction: snapshot.compaction,
    }),
    exitCode: 0,
  }
}

/**
 * The API-price estimate of a period: the whole period, and each group of a grouping that has one.
 * The reader is opened once for all of them, and reads OpenCode's database live.
 */
async function readEstimates(
  config: Config,
  groupBy: UsageGroupBy,
  range: { from: number; to: number },
  groups: Array<UsageGroup>,
): Promise<SideEstimates> {
  return withEstimator(config, async (estimate) => {
    const byKey = new Map<string, ApiEstimate>()
    if (ESTIMATED.has(groupBy)) {
      for (const group of groups) {
        const request = groupRequest(groupBy, group.key, range)
        if (request !== undefined) {
          byKey.set(group.key, await estimate(request))
        }
      }
    }
    return { total: await estimate({ scope: "range", window: range }), byKey }
  })
}

/** The whole-period estimate as the JSON has always reported it. */
function apiPricingJson(estimate: ApiEstimate): ApiPricingJson {
  return {
    status: estimate.usd === undefined ? "unavailable" : "available",
    ...(estimate.usd === undefined ? {} : { estimateUsd: estimate.usd }),
    coverage: {
      priced: estimate.priced,
      unpriced: estimate.unpriced,
      unknownRoute: estimate.unknownRoute,
    },
  }
}

/**
 * The note for a comparison whose estimate has groups with no priced request: those count as 0 in
 * the API-price figures, which would otherwise read as a $0 estimate.
 */
function unpricedNotes(...sides: Array<SideEstimates | undefined>): Array<string> {
  const unpriced = sides.some(
    (side) =>
      side !== undefined &&
      ([...side.byKey.values()].some((estimate) => estimate.usd === undefined) ||
        side.total.usd === undefined),
  )
  return unpriced
    ? ["API-price USD counts an estimate with no priced request as 0, not as unknown."]
    : []
}

function textUsage(view: {
  groupBy: UsageGroupBy
  period: ResolvedPeriod
  syncedAt: string | null
  totals: { tokens: number; recordedUsd: number; unpriced: number }
  rows: Array<Row>
  limit: number
  estimates?: SideEstimates
  compaction: CompactionSum
}): string {
  const { period, rows, totals, estimates } = view
  const synced = view.syncedAt === null ? "not synced" : `synced ${view.syncedAt}`
  const shown = rows.slice(0, view.limit)
  const perGroup = estimates !== undefined && ESTIMATED.has(view.groupBy)
  const lines = [
    `Usage by ${view.groupBy} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${synced}`,
    `Tokens: ${totals.tokens.toLocaleString()} · Recorded USD: ${formatRecordedOrDash(totals.recordedUsd, totals.unpriced)}`,
    "",
    [
      `${HEADINGS[view.groupBy]}`,
      "Tokens",
      "Recorded USD",
      ...(perGroup ? ["API-price USD"] : []),
    ].join("\t"),
    ...shown.map((row) =>
      [
        row.name,
        row.tokens.toLocaleString(),
        formatRecordedOrDash(row.recordedUsd, row.unpriced),
        ...(perGroup ? [usdOrDash(estimates?.byKey.get(row.key))] : []),
      ].join("\t"),
    ),
  ]
  if (estimates) {
    const total = estimates.total
    lines.push(
      "",
      `API-price estimate: ${usdOrDash(total)}`,
      `Coverage: ${total.priced} priced · ${total.unpriced} unpriced · ${total.unknownRoute} unknown route`,
    )
  }
  lines.push(
    "",
    `Unpriced requests: ${totals.unpriced.toLocaleString()}`,
    `Compactions: ${view.compaction.count.toLocaleString()} · ${formatRecordedOrDash(view.compaction.cost, view.compaction.count)} recorded, outside the totals`,
  )
  if (rows.length === 0) {
    lines.push("", "Note: No requests in this period.")
  }
  if (rows.length > shown.length) {
    lines.push(
      "",
      `Note: Showing ${shown.length} of ${rows.length} groups. Use --limit to see more.`,
    )
  }
  return `${lines.join("\n")}\n`
}

/** An estimate as text: a dash when no request could be priced. */
const usdOrDash = (estimate: ApiEstimate | undefined) =>
  estimate?.usd === undefined ? "–" : formatRecordedUsd(estimate.usd)
