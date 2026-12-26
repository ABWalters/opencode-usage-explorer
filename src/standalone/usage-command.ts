import { resolveConfig } from "../server/options.ts"
import type { Config } from "../server/options.ts"
import { createUsage } from "../server/usage.ts"
import { readMeta } from "../server/db/store/schema.ts"
import { firstCreated } from "../server/db/store/query.ts"
import { groupsBy } from "../server/db/store/usage-query.ts"
import type { UsageGroup } from "../model/usage-groups.ts"
import { databaseOption } from "./database-option.ts"
import type { ResolvedPeriod } from "./period.ts"
import { inSnapshot, liveTitles, openForRead, storePeriod } from "./store-read.ts"
import { parseUsageArgs } from "./usage-args.ts"
import type { UsageGroupBy } from "./usage-args.ts"
import { formatRecordedUsd } from "./usd.ts"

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

type Row = { key: string; name: string; tokens: number; recordedUsd: number }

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
  // Check the period before any refresh, so a bad period fails with exit 2 and writes nothing.
  storePeriod(parsed.period, undefined, now)
  const config = resolveConfig({
    ...(databaseOption(parsed.database) ? { database: databaseOption(parsed.database) } : {}),
    fillApiPricing: parsed.apiPricing,
  })
  const store = openForRead({ sourcePath: config.path, now, noSync: parsed.noSync, env })
  let snapshot: { period: ResolvedPeriod; groups: Array<UsageGroup>; syncedAt: number | null }
  try {
    snapshot = inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      return {
        period,
        groups: groupsBy(
          store,
          parsed.groupBy,
          { from: period.from, to: period.to },
          period.timeZone,
        ),
        syncedAt: readMeta(store)?.syncedAt ?? null,
      }
    })
  } finally {
    store.close()
  }
  const { period } = snapshot
  const titles =
    parsed.groupBy === "tree"
      ? liveTitles(
          config.path,
          snapshot.groups.map((group) => group.key),
        )
      : new Map<string, string>()
  const rows: Array<Row> = snapshot.groups.map((group) => ({
    key: group.key,
    name: titles.get(group.key) || group.key,
    tokens: group.tokens,
    recordedUsd: group.cost,
  }))
  const totals = {
    tokens: rows.reduce((sum, row) => sum + row.tokens, 0),
    recordedUsd: rows.reduce((sum, row) => sum + row.recordedUsd, 0),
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
      groups: rows.map(({ key, name, tokens, recordedUsd }) => ({
        key,
        name,
        tokens,
        recordedUsd,
      })),
      syncedAt,
      ...(apiPricing ? { apiPricing } : {}),
    }
    return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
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
  totals: { tokens: number; recordedUsd: number }
  rows: Array<Row>
  limit: number
  apiPricing?: ApiEstimate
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
