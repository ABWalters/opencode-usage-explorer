import { resolveConfig } from "../server/options.ts"
import type { Config } from "../server/options.ts"
import { readMeta } from "../server/db/store/schema.ts"
import { firstCreated } from "../server/db/store/query.ts"
import { compactionTotals, excludedTempSessions, groupsBy } from "../server/db/store/usage-query.ts"
import { compactionJson } from "../model/usage-groups.ts"
import type { CompactionSum, TokenTypes, UsageGroup } from "../model/usage-groups.ts"
import { compareBlock } from "../model/compare.ts"
import { databaseOption } from "./database-option.ts"
import { resolveComparison } from "./compare-period.ts"
import type { Comparison } from "./compare-period.ts"
import { compareLines } from "./compare-text.ts"
import { compareView } from "./compare-view.ts"
import { UsageArgumentError } from "./period.ts"
import type { ResolvedPeriod } from "./period.ts"
import { inSnapshot, liveTitles, openForRead, storePeriod } from "./store-read.ts"
import { parseUsageArgs } from "./usage-args.ts"
import type { UsageGroupBy } from "./usage-args.ts"
import { usageSpecs } from "./usage-compare.ts"
import type { SideEstimates, UsageSide } from "./usage-compare.ts"
import { PARTIAL_NOTE, compactionCostText, formatRecordedOrDash } from "./usd.ts"
import {
  ESTIMATED_GROUPINGS,
  coverageOf,
  estimateText,
  groupRequest,
  withEstimator,
} from "./api-estimates.ts"
import type { ApiEstimate, EstimateDeps } from "./api-estimates.ts"
import { MissingProviderError } from "../shared/missing-provider.ts"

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

type Row = {
  key: string
  name: string
  requests: number
  tokens: number
  recordedUsd: number
  unpriced: number
  types: TokenTypes
}

/** The whole-period estimate as the JSON reports it: `status` says whether any request was priced. */
type ApiPricingJson = {
  status: "available" | "unavailable"
  estimateUsd?: number
  coverage: { priced: number; unpriced: number; unknownRoute: number }
  priceAs?: Array<{ from: string; to: string }>
}

/**
 * `usage` answers from the store for any period, refreshed first unless `--no-sync`. Titles are
 * read live for session groups. `--api-pricing` stays a live read of OpenCode's database over the
 * same periods: its prices need the credential route, which the store does not keep. `deps` lets
 * tests inject a rate catalogue; the CLI passes none.
 */
export async function executeUsage(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
  deps: EstimateDeps = {},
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
    /** Sessions in temp directories with usage in the period, left out unless `--include-temp`. */
    excludedTemp: number
    syncedAt: number | null
    /** The `--price-as` sources with no request in the period. */
    unmatchedPriceAs: Array<string>
  }
  try {
    // Both periods are read in one snapshot, so a refresh cannot split the two figures.
    snapshot = inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      const comparison =
        parsed.vs === undefined ? undefined : resolveComparison(period, parsed.vs, ANY_RANGE, now)
      const scoped = (range: ResolvedPeriod) => ({
        from: range.from,
        to: range.to,
        excludeTemp: !parsed.includeTemp,
      })
      const groupsOf = (range: ResolvedPeriod) =>
        groupsBy(store, parsed.groupBy, scoped(range), range.timeZone)
      return {
        period,
        comparison,
        groups: groupsOf(period),
        comparedGroups: comparison === undefined ? undefined : groupsOf(comparison.b),
        compaction: compactionTotals(store, scoped(period)),
        excludedTemp: parsed.includeTemp ? 0 : excludedTempSessions(store, scoped(period)),
        syncedAt: readMeta(store)?.syncedAt ?? null,
        unmatchedPriceAs: parsed.priceAs
          .map((pair) => pair.split("=")[0] ?? "")
          .filter((route) => !hasRequestOnRoute(store, route, period)),
      }
    })
  } finally {
    store.close()
  }
  if (snapshot.unmatchedPriceAs.length > 0) {
    throw new UsageArgumentError(
      `--price-as ${snapshot.unmatchedPriceAs.join(", ")} matches no request in the period; check the provider/model names.`,
    )
  }
  const { period, comparison, groups, comparedGroups } = snapshot
  const titleKeys = [...groups, ...(comparedGroups ?? [])]
  const titles =
    parsed.groupBy === "tree"
      ? liveTitles(
          config.path,
          titleKeys.map((group) => group.key),
        )
      : new Map<string, string>()
  const rows: Array<Row> = groups.map((group) => ({
    key: group.key,
    name: titles.get(group.key) || group.key,
    requests: group.requests,
    tokens: group.tokens,
    recordedUsd: group.cost,
    unpriced: group.unpriced,
    types: group.types,
  }))
  const specs = usageSpecs(parsed.groupBy, HEADINGS[parsed.groupBy], parsed.apiPricing)
  // Text prints only the first `--limit` rows of each table, so only those get an estimate. In a
  // comparison, the rows come from the table's own order, which is known before any estimate.
  const printedKeys = printedKeysOf({
    json: parsed.json,
    limit: parsed.limit,
    rows,
    compare:
      comparison && comparedGroups
        ? compareView(
            comparison,
            specs,
            { groups, names: titles },
            { groups: comparedGroups, names: titles },
          )
        : undefined,
  })
  const excludeTemp = !parsed.includeTemp
  const estimates = parsed.apiPricing
    ? await readEstimates(
        config,
        deps,
        parsed.groupBy,
        period,
        groups,
        printedKeys,
        parsed.priceAs,
        excludeTemp,
      )
    : undefined
  const comparedEstimates =
    parsed.apiPricing && comparison && comparedGroups
      ? await readEstimates(
          config,
          deps,
          parsed.groupBy,
          comparison.b,
          comparedGroups,
          printedKeys,
          parsed.priceAs,
          excludeTemp,
        )
      : undefined
  const compare =
    comparison && comparedGroups
      ? compareView(
          comparison,
          specs,
          { groups, names: titles, estimates } satisfies UsageSide,
          {
            groups: comparedGroups,
            names: titles,
            estimates: comparedEstimates,
          } satisfies UsageSide,
        )
      : undefined
  const totals = {
    requests: rows.reduce((sum, row) => sum + row.requests, 0),
    tokens: rows.reduce((sum, row) => sum + row.tokens, 0),
    recordedUsd: rows.reduce((sum, row) => sum + row.recordedUsd, 0),
    unpriced: rows.reduce((sum, row) => sum + row.unpriced, 0),
  }
  const syncedAt = snapshot.syncedAt === null ? null : new Date(snapshot.syncedAt).toISOString()
  const notes = partialNotes([estimates, comparedEstimates], [groups, comparedGroups ?? []])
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
      groups: rows.map(({ key, name, requests, tokens, recordedUsd, unpriced, types }) => {
        const estimate = estimates?.byKey.get(key)
        return {
          key,
          name,
          requests,
          tokens,
          tokenTypes: types,
          recordedUsd,
          unpriced,
          // Added with --api-pricing for the groupings that have an estimate. null when no
          // request could be priced; coverage counts the requests on each side of that.
          ...(estimate ? { apiUsd: estimate.usd ?? null, apiCoverage: coverageOf(estimate) } : {}),
        }
      }),
      // Compactions are outside the totals and the groups: their recorded cost is shown apart.
      compaction: compactionJson(snapshot.compaction),
      // Sessions in system temp directories that the period leaves out (see --include-temp).
      includeTemp: parsed.includeTemp,
      excluded: { temporaryDirectory: snapshot.excludedTemp },
      syncedAt,
      ...(estimates
        ? { apiPricing: apiPricingJson(estimates.total, priceAsJson(parsed.priceAs)) }
        : {}),
      // Added only with --vs, so the fields above keep period A alone.
      ...(compare ? { compare: compareBlock(compare.head, compare.sections, notes) } : {}),
    }
    return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
  }
  if (compare) {
    const lines = compareLines({
      heading: [`Usage compare by ${parsed.groupBy}`],
      head: compare.head,
      parts: compare.parts,
      limit: parsed.limit,
      notes,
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
      excludedTemp: snapshot.excludedTemp,
      priceAs: parsed.priceAs,
    }),
    exitCode: 0,
  }
}

/**
 * The group keys whose estimate is needed. JSON has every group; text has the rows it prints. In a
 * comparison the printed rows are the first `limit` of the groups table, in the table's order.
 * Returns undefined when every group is needed.
 */
function printedKeysOf(view: {
  json: boolean
  limit: number
  rows: Array<Row>
  compare: ReturnType<typeof compareView<UsageSide>> | undefined
}): Set<string> | undefined {
  if (view.json) {
    return undefined
  }
  const order = view.compare
    ? (view.compare.sections.find((section) => section.id === "groups")?.rows ?? []).map(
        (row) => row.key,
      )
    : view.rows.map((row) => row.key)
  return new Set(order.slice(0, view.limit))
}

/**
 * The API-price estimate of a period: the whole period, and each group of a grouping that has one
 * and is in `keep` (every group when `keep` is undefined). The reader is opened once for all of
 * them, and reads OpenCode's database live.
 */
async function readEstimates(
  config: Config,
  deps: EstimateDeps,
  groupBy: UsageGroupBy,
  range: { from: number; to: number },
  groups: Array<UsageGroup>,
  keep: Set<string> | undefined,
  priceAs: Array<string>,
  excludeTemp: boolean,
): Promise<SideEstimates> {
  // `--price-as` and temp exclusion change every request of the estimate the same way, so they
  // ride on each one.
  const priced = {
    ...(priceAs.length > 0 ? { priceAs } : {}),
    ...(excludeTemp ? { excludeTemp: true } : {}),
  }
  return withEstimator(config, deps, async (estimate) => {
    const byKey = new Map<string, ApiEstimate>()
    if (ESTIMATED_GROUPINGS.has(groupBy)) {
      for (const group of groups) {
        const request =
          keep === undefined || keep.has(group.key)
            ? groupRequest(groupBy, group.key, range)
            : undefined
        if (request !== undefined) {
          byKey.set(group.key, await estimate({ ...request, ...priced }))
        }
      }
    }
    return { total: await estimate({ scope: "range", window: range, ...priced }), byKey }
  }).catch(missingProviderAsUsage)
}

/** A `--price-as` target that models.dev does not list is a bad argument: exit 2, not a failed read. */
function missingProviderAsUsage(error: unknown): never {
  if (error instanceof MissingProviderError) {
    throw new UsageArgumentError(error.message)
  }
  throw error
}

/** Whether the store has a request on `provider/model` in the period. */
function hasRequestOnRoute(
  store: ReturnType<typeof openForRead>,
  route: string,
  period: { from: number; to: number },
): boolean {
  const [provider = "", ...model] = route.split("/")
  const row = store
    .query(
      `SELECT 1 AS found FROM requests WHERE provider = ? AND model = ?
        AND created >= ? AND created <= ? LIMIT 1`,
    )
    .get(provider, model.join("/"), period.from, period.to)
  return row !== null && row !== undefined
}

/** The `--price-as` pairs as the JSON names them: the source route and the target model. */
function priceAsJson(pairs: Array<string>) {
  return pairs.map((pair) => {
    const [from, to] = pair.split("=")
    return { from: from ?? "", to: to ?? "" }
  })
}

/**
 * The whole-period estimate as the JSON reports it. With `--price-as`, the pairs are named, since
 * their routes are list-price equivalents and not what was paid.
 */
function apiPricingJson(
  estimate: ApiEstimate,
  priceAs: Array<{ from: string; to: string }>,
): ApiPricingJson {
  return {
    status: estimate.usd === undefined ? "unavailable" : "available",
    ...(estimate.usd === undefined ? {} : { estimateUsd: estimate.usd }),
    coverage: coverageOf(estimate),
    ...(priceAs.length > 0 ? { priceAs } : {}),
  }
}

/** Whether an estimate that has a figure leaves out some requests. */
const isPartialEstimate = (estimate: ApiEstimate | undefined) =>
  estimate !== undefined &&
  estimate.usd !== undefined &&
  estimate.unpriced + estimate.unknownRoute > 0

/**
 * The note for figures that leave out some requests: a recorded cost with an unpriced request, or
 * an estimate with a request it could not price. Empty when every figure covers all its requests.
 */
function partialNotes(
  sides: Array<SideEstimates | undefined>,
  groupSides: Array<Array<Pick<UsageGroup, "unpriced">>>,
): Array<string> {
  const recorded = groupSides.some((groups) => groups.some((group) => group.unpriced > 0))
  const estimated = sides.some(
    (side) =>
      side !== undefined &&
      (isPartialEstimate(side.total) || [...side.byKey.values()].some(isPartialEstimate)),
  )
  return recorded || estimated ? [PARTIAL_NOTE] : []
}

function textUsage(view: {
  groupBy: UsageGroupBy
  period: ResolvedPeriod
  syncedAt: string | null
  totals: { requests: number; tokens: number; recordedUsd: number; unpriced: number }
  rows: Array<Row>
  limit: number
  estimates?: SideEstimates
  compaction: CompactionSum
  excludedTemp: number
  priceAs: Array<string>
}): string {
  const { period, rows, totals, estimates } = view
  const synced = view.syncedAt === null ? "not synced" : `synced ${view.syncedAt}`
  const shown = rows.slice(0, view.limit)
  const perGroup = estimates !== undefined && ESTIMATED_GROUPINGS.has(view.groupBy)
  const lines = [
    `Usage by ${view.groupBy} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${synced}`,
    `Requests: ${totals.requests.toLocaleString()} · Tokens: ${totals.tokens.toLocaleString()} · Recorded USD: ${formatRecordedOrDash(totals.recordedUsd, totals.unpriced)}`,
    "",
    [
      `${HEADINGS[view.groupBy]}`,
      "Requests",
      "Tokens",
      "Recorded USD",
      ...(perGroup ? ["API-price USD"] : []),
    ].join("\t"),
    ...shown.map((row) =>
      [
        row.name,
        row.requests.toLocaleString(),
        row.tokens.toLocaleString(),
        formatRecordedOrDash(row.recordedUsd, row.unpriced),
        ...(perGroup ? [estimateText(estimates?.byKey.get(row.key))] : []),
      ].join("\t"),
    ),
  ]
  if (estimates) {
    const total = estimates.total
    lines.push(
      "",
      `API-price estimate: ${estimateText(total)}`,
      `Coverage: ${total.priced} priced · ${total.unpriced} unpriced · ${total.unknownRoute} unknown route`,
    )
  }
  lines.push(
    "",
    `Unpriced requests: ${totals.unpriced.toLocaleString()}`,
    `Compactions: ${view.compaction.count.toLocaleString()} · ${compactionCostText(view.compaction.cost, view.compaction.count)} recorded, outside the totals`,
  )
  if (view.excludedTemp > 0) {
    lines.push(
      "",
      `Excluded: ${view.excludedTemp.toLocaleString()} ${view.excludedTemp === 1 ? "session" : "sessions"} in system temp directories (--include-temp counts them)`,
    )
  }
  if (view.priceAs.length > 0) {
    const anthropic = view.priceAs.some((pair) => pair.split("=")[1]?.startsWith("anthropic/"))
    lines.push(
      "",
      `Note: ${view.priceAs.join(", ")} priced as list-price equivalents (--price-as), not invoices.${
        anthropic
          ? " Anthropic cache writes use the 5-minute rate; OpenCode does not record the cache lifetime."
          : ""
      }`,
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
  const notes = partialNotes([estimates], [rows])
  if (notes.length > 0) {
    lines.push("", `Note: ${notes[0]}`)
  }
  return `${lines.join("\n")}\n`
}
