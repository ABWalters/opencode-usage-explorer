import { resolveConfig } from "../server/options.ts"
import type { Config } from "../server/options.ts"
import { createUsage } from "../server/usage.ts"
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
import type { UsageSide } from "./usage-compare.ts"
import { formatRecordedUsd } from "./usd.ts"

/** Compare periods have no 30-day limit: the store answers any range, as `usage` always does. */
const ANY_RANGE = Number.POSITIVE_INFINITY

/** The `usage --json` schema. Version 1 fields keep their names and meaning. */
const SCHEMA_VERSION = 1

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

type ApiEstimate = {
  status: "available" | "unavailable"
  estimateUsd?: number
  coverage: { priced: number; unpriced: number; unknownRoute: number }
}

/**
 * `usage` answers from the store for any period, refreshed first unless `--no-sync`. Titles are
 * read live for session groups. `--api-pricing` stays a live read of OpenCode's database over the
 * same period: its prices need the credential route, which the store does not keep.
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
          usageSpecs(parsed.groupBy, HEADINGS[parsed.groupBy]),
          { groups: snapshot.groups, names: titles } satisfies UsageSide,
          { groups: snapshot.comparedGroups, names: titles } satisfies UsageSide,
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
  const apiPricing = parsed.apiPricing
    ? await apiEstimate(config, { from: period.from, to: period.to })
    : undefined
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
      groups: rows.map(({ key, name, tokens, recordedUsd, unpriced }) => ({
        key,
        name,
        tokens,
        recordedUsd,
        unpriced,
      })),
      // Compactions are outside the totals and the groups: their recorded cost is shown apart.
      compaction: compactionJson(snapshot.compaction),
      syncedAt,
      ...(apiPricing ? { apiPricing } : {}),
      // Added only with --vs, so the fields above keep period A alone.
      ...(compare ? { compare: compareBlock(compare.head, compare.sections, []) } : {}),
    }
    return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
  }
  if (compare) {
    const lines = compareLines({
      heading: [`Usage compare by ${parsed.groupBy}`],
      head: compare.head,
      parts: compare.parts,
      limit: parsed.limit,
      notes: [],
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
      apiPricing,
      compaction: snapshot.compaction,
    }),
    exitCode: 0,
  }
}

/** The API-price estimate for the same scope as the usage, separate from recorded cost. */
async function apiEstimate(config: Config, window: { from: number; to: number }) {
  const usage = createUsage({ ...config, listModels: async () => [] })
  try {
    const result = await usage.apiPricing({ scope: "range", window })
    const coverage = {
      priced: result.priced,
      unpriced: result.unpriced,
      unknownRoute: result.unknownRoute,
    }
    return result.priced > 0
      ? ({ status: "available", estimateUsd: result.cost, coverage } satisfies ApiEstimate)
      : ({ status: "unavailable", coverage } satisfies ApiEstimate)
  } finally {
    usage.close()
  }
}

function textUsage(view: {
  groupBy: UsageGroupBy
  period: ResolvedPeriod
  syncedAt: string | null
  totals: { tokens: number; recordedUsd: number; unpriced: number }
  rows: Array<Row>
  limit: number
  apiPricing?: ApiEstimate
  compaction: CompactionSum
}): string {
  const { period, rows, totals } = view
  const synced = view.syncedAt === null ? "not synced" : `synced ${view.syncedAt}`
  const shown = rows.slice(0, view.limit)
  const lines = [
    `Usage by ${view.groupBy} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${synced}`,
    `Tokens: ${totals.tokens.toLocaleString()} · Recorded USD: ${formatRecordedUsd(totals.recordedUsd)}`,
    "",
    `${HEADINGS[view.groupBy]}\tTokens\tRecorded USD`,
    ...shown.map(
      (row) => `${row.name}\t${row.tokens.toLocaleString()}\t${formatRecordedUsd(row.recordedUsd)}`,
    ),
  ]
  if (view.apiPricing) {
    const estimate = view.apiPricing
    lines.push(
      "",
      estimate.status === "available"
        ? `API-price estimate: ${formatRecordedUsd(estimate.estimateUsd ?? 0)}`
        : "API-price estimate: unavailable",
      `Coverage: ${estimate.coverage.priced} priced · ${estimate.coverage.unpriced} unpriced · ${estimate.coverage.unknownRoute} unknown route`,
    )
  }
  lines.push(
    "",
    `Unpriced requests: ${totals.unpriced.toLocaleString()}`,
    `Compactions: ${view.compaction.count.toLocaleString()} · ${formatRecordedUsd(view.compaction.cost)} recorded, outside the totals`,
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
