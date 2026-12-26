import { existsSync } from "node:fs"
import { resolveConfig } from "../server/options.ts"
import { readTitles } from "../server/db/readers/store-source.ts"
import { CACHE_RULE, CACHE_RULES_VERSION } from "../model/cache-rule.ts"
import { sortGroups, totalsOf } from "../model/cache-report.ts"
import type { CacheGroup, CacheTotals, ReasonTotals } from "../model/cache-report.ts"
import { databaseOption } from "./database-option.ts"
import { dateAt, resolvePeriod } from "./period.ts"
import type { ResolvedPeriod } from "./period.ts"
import { parseCacheArgs } from "./store-args.ts"
import type { CacheArgs } from "./store-args.ts"
import { storeDir } from "../server/db/store/paths.ts"
import { cacheGroups, cacheTotal, firstCreated } from "../server/db/store/query.ts"
import { readMeta } from "../server/db/store/schema.ts"
import { openReadyStore, openSource, syncStore } from "../server/db/store/sync.ts"

const CACHE_SCHEMA_VERSION = 1

type StoreHandle = ReturnType<typeof openReadyStore>

/** Cache figures cover any period the store holds, so the usage limit does not apply here. */
const UNLIMITED = Number.POSITIVE_INFINITY

const HEADINGS: Record<CacheArgs["groupBy"], string> = {
  model: "Model",
  agent: "Agent",
  session: "Session",
  trigger: "Trigger",
}

/**
 * The period for `cache`. `--all` runs from the first request the store holds, so the printed
 * dates are real; an empty store runs from today.
 */
function cachePeriod(parsed: CacheArgs, first: number | undefined, now: number): ResolvedPeriod {
  const base = resolvePeriod(
    {
      last: parsed.last,
      thisWeek: parsed.thisWeek,
      from: parsed.from,
      to: parsed.to,
      tz: parsed.tz,
      all: parsed.all,
    },
    now,
    UNLIMITED,
  )
  if (base.kind !== "all") {
    return base
  }
  const start = first ?? now
  const dated = resolvePeriod(
    { from: dateAt(start, base.timeZone), to: dateAt(now, base.timeZone), tz: base.timeZone },
    now,
    UNLIMITED,
  )
  return { ...dated, kind: "all" }
}

export async function executeCache(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseCacheArgs(args)
  // Check the period before any sync or store write, so a bad period fails with exit 2 at once.
  cachePeriod(parsed, undefined, now)
  const config = resolveConfig({ database: databaseOption(parsed.database) })
  const dir = storeDir(env)
  if (!parsed.noSync) {
    syncStore({ sourcePath: config.path, dir, rebuild: false, now })
  }
  const store = openReadyStore(config.path, dir)
  try {
    const snapshot = readSnapshot(store, parsed, now)
    const { period, totals, syncedAt } = snapshot
    const sorted = sortGroups(snapshot.rows, parsed.limit)
    const titles = sessionTitles(parsed, config.path, sorted.groups)
    const groups = sorted.groups.map((group) => ({
      ...group,
      name: titles.get(group.key) || group.key,
    }))
    const warnings = warningsFor(totals, sorted.rows, groups.length, sorted.truncated, groups)
    if (parsed.json) {
      return {
        stdout: `${JSON.stringify(jsonView(parsed, period, syncedAt, totals, groups, warnings, sorted.truncated))}\n`,
        exitCode: 0,
      }
    }
    return {
      stdout: textCache({ groupBy: parsed.groupBy, period, syncedAt, totals, groups, warnings }),
      exitCode: 0,
    }
  } finally {
    store.close()
  }
}

/**
 * Every figure one `cache` answer prints, read in one read transaction so that a concurrent
 * refresh cannot change the totals, the groups and the sync time between the queries.
 */
function readSnapshot(store: StoreHandle, parsed: CacheArgs, now: number) {
  store.run("BEGIN")
  try {
    const period = cachePeriod(parsed, firstCreated(store), now)
    const window = { from: period.from, to: period.to }
    return {
      period,
      totals: totalsOf(cacheTotal(store, window)),
      rows: cacheGroups(store, parsed.groupBy, window),
      syncedAt: readMeta(store)?.syncedAt ?? null,
    }
  } finally {
    store.run("COMMIT")
  }
}

function jsonView(
  parsed: CacheArgs,
  period: ResolvedPeriod,
  syncedAt: number | null,
  totals: CacheTotals,
  groups: Array<CacheGroup & { name: string }>,
  warnings: Array<string>,
  truncated: boolean,
) {
  return {
    schemaVersion: CACHE_SCHEMA_VERSION,
    rulesVersion: CACHE_RULES_VERSION,
    syncedAt: syncedAt === null ? null : new Date(syncedAt).toISOString(),
    groupBy: parsed.groupBy,
    period: {
      from: period.fromDate,
      to: period.toDate,
      timeZone: period.timeZone,
      kind: period.kind,
    },
    rule: {
      idleGapMs: CACHE_RULE.idleGapMs,
      minPromptTokens: CACHE_RULE.minPromptTokens,
      minResentTokens: CACHE_RULE.minResentTokens,
      minResentShare: CACHE_RULE.minResentShare,
      hitRate: "cache read / (input + cache read + cache write)",
      resentTokens:
        "max(0, smaller prompt of this and the previous request - cache read), misses only",
    },
    totals,
    groups,
    warnings,
    truncated,
  }
}

/** Titles are read live from OpenCode, and only for the rows a command prints. */
function sessionTitles(
  parsed: CacheArgs,
  sourcePath: string,
  groups: Array<CacheGroup>,
): Map<string, string> {
  if (parsed.groupBy !== "session" || groups.length === 0 || !existsSync(sourcePath)) {
    return new Map()
  }
  const source = openSource(sourcePath)
  try {
    return readTitles(
      source,
      groups.map((group) => group.key),
    )
  } finally {
    source.close()
  }
}

function warningsFor(
  totals: CacheTotals,
  rows: number,
  shown: number,
  truncated: boolean,
  groups: Array<CacheGroup>,
): Array<string> {
  const warnings: Array<string> = []
  if (totals.requests === 0) {
    warnings.push("No requests in this period.")
  }
  if (totals.approximate || groups.some((group) => group.approximate)) {
    warnings.push(
      "claude-agent rows can add up several API calls, so their cache figures are approximate.",
    )
  }
  if (truncated) {
    warnings.push(`Showing ${shown} of ${rows} rows. Use --limit to see more.`)
  }
  return warnings
}

function rate(value: number | null): string {
  return value === null ? "no cache data" : `${(value * 100).toFixed(1)}%`
}

function reasonText(name: string, reason: ReasonTotals): string {
  return `${name} ${reason.misses.toLocaleString()} (${reason.resentTokens.toLocaleString()} tokens)`
}

function textCache(view: {
  groupBy: CacheArgs["groupBy"]
  period: ResolvedPeriod
  syncedAt: number | null
  totals: CacheTotals
  groups: Array<CacheGroup & { name: string }>
  warnings: Array<string>
}): string {
  const { totals, period } = view
  const synced =
    view.syncedAt === null ? "not synced" : `synced ${new Date(view.syncedAt).toISOString()}`
  const lines = [
    `Cache health by ${view.groupBy} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${synced}`,
    `Requests ${totals.requests.toLocaleString()} · Hit rate ${rate(totals.hitRate)} · Misses ${totals.misses.toLocaleString()} · Re-sent ${totals.resentTokens.toLocaleString()} tokens`,
    `Misses by reason: ${reasonText("idle", totals.reasons.idle)} · ${reasonText("prompt changed", totals.reasons["prompt-changed"])} · ${reasonText("unexplained", totals.reasons.unexplained)}`,
    "",
    [
      HEADINGS[view.groupBy],
      "Requests",
      "Hit rate",
      "Misses",
      "Re-sent tokens",
      "Idle misses",
      "Prompt-changed misses",
      "Unexplained misses",
    ].join("\t"),
    ...view.groups.map((group) =>
      [
        group.approximate ? `${group.name} (approx.)` : group.name,
        group.requests.toLocaleString(),
        rate(group.hitRate),
        group.misses.toLocaleString(),
        group.resentTokens.toLocaleString(),
        group.reasons.idle.misses.toLocaleString(),
        group.reasons["prompt-changed"].misses.toLocaleString(),
        group.reasons.unexplained.misses.toLocaleString(),
      ].join("\t"),
    ),
  ]
  for (const warning of view.warnings) {
    lines.push("", `Note: ${warning}`)
  }
  return `${lines.join("\n")}\n`
}
