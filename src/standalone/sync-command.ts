import { resolveConfig } from "../server/options.ts"
import { createUsage } from "../server/usage.ts"
import { liveCacheFigures, storeFigures } from "../server/db/store/check.ts"
import type { CacheSums } from "../model/cache-report.ts"
import { databaseOption } from "./database-option.ts"
import { resolvePeriod } from "./period.ts"
import { parseSyncArgs } from "./store-args.ts"
import { storeDir } from "../server/db/store/paths.ts"
import { syncStore } from "../server/db/store/sync.ts"
import type { SyncOutcome } from "../server/db/store/sync.ts"
import type { Window } from "../server/db/store/query.ts"
import { MINUTE } from "../shared/time.ts"

/** The window `--check` compares, as the spec defines it: the last 30 days. */
const CHECK_DAYS = "30d"

/**
 * The compared window ends this long before now. OpenCode writes while a check runs, and the
 * newest requests may still be streaming, so the check leaves them out.
 */
const SETTLE_MS = 2 * MINUTE

/** Recorded cost may differ in the last digits of a float sum, never more than this. */
const COST_TOLERANCE = 1e-6

/**
 * `sync` refreshes the store and prints what it did. `--check` then compares the store with two
 * live reads of the same window: OpenCode's usage read (the plugin's own path) for usage, and a
 * store built from scratch for cache figures. Any difference is listed and the exit code is 1.
 */
export async function executeSync(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseSyncArgs(args)
  const config = resolveConfig({ database: databaseOption(parsed.database) })
  const dir = storeDir(env)
  const refresh = () => syncStore({ sourcePath: config.path, dir, rebuild: parsed.rebuild, now })
  const outcome = refresh()
  const summary = summaryOf(outcome)
  if (!parsed.check) {
    return { stdout: `${summary}\n`, exitCode: 0 }
  }
  // OpenCode may have written between the refresh and the live reads. A difference is re-checked
  // once after a second refresh; only a difference that survives both is reported.
  let problems = await compareWithLive(config.path, dir, now)
  if (problems.length > 0) {
    refresh()
    problems = await compareWithLive(config.path, dir, now)
  }
  if (problems.length > 0) {
    const lines = problems.map((problem) => `  ${problem}`).join("\n")
    return {
      stdout: `${summary}\nThe store differs from the live read of the last 30 days:\n${lines}\n`,
      exitCode: 1,
    }
  }
  return {
    stdout: `${summary}\nThe store matches the live read of the last 30 days.\n`,
    exitCode: 0,
  }
}

function summaryOf({ storePath, result, ms }: SyncOutcome): string {
  return (
    `Store ${storePath}: ${result.sessions} sessions, ${result.requests} requests, ` +
    `${result.events} events. ${result.rebuilt ? "Rebuilt" : "Refreshed"}: ${result.loaded} ` +
    `session${result.loaded === 1 ? "" : "s"} read, ${result.removed} removed, in ${Math.round(ms)} ms.`
  )
}

/** Every difference between the store and the live reads, one line each. */
async function compareWithLive(
  sourcePath: string,
  dir: string,
  now: number,
): Promise<Array<string>> {
  const window = resolvePeriod({ last: CHECK_DAYS }, now, 30)
  const range: Window = { from: window.from, to: now - SETTLE_MS }
  const stored = storeFigures(sourcePath, dir, range)
  const usage = createUsage({ path: sourcePath, listModels: async () => [] })
  let liveGroups: Array<{ key: string; tokens: number; recordedUsd: number }>
  try {
    liveGroups = (await usage.report({ from: range.from, to: range.to, groupBy: "model" })).groups
  } finally {
    usage.close()
  }
  const live = liveCacheFigures(sourcePath, now, range)
  return [...compareUsage(stored.usage, liveGroups), ...compareCache(stored.cache, live)]
}

type UsageRow = { key: string; tokens: number; cost: number }

const side = (row: unknown) => (row === undefined ? "lacks it" : "has it")

function compareUsage(
  stored: Array<UsageRow>,
  live: Array<{ key: string; tokens: number; recordedUsd: number }>,
): Array<string> {
  const problems: Array<string> = []
  const mine = new Map(stored.map((row) => [row.key, row]))
  const theirs = new Map(live.map((row) => [row.key, row]))
  for (const key of new Set([...mine.keys(), ...theirs.keys()])) {
    const a = mine.get(key)
    const b = theirs.get(key)
    if (!a || !b) {
      problems.push(`usage ${key}: store ${side(a)}, live ${side(b)}`)
      continue
    }
    if (a.tokens !== b.tokens) {
      problems.push(`usage ${key} tokens: store ${a.tokens}, live ${b.tokens}`)
    }
    const tolerance = COST_TOLERANCE * Math.max(1, Math.abs(b.recordedUsd))
    if (Math.abs(a.cost - b.recordedUsd) > tolerance) {
      problems.push(`usage ${key} recorded USD: store ${a.cost}, live ${b.recordedUsd}`)
    }
  }
  return problems
}

const CACHE_FIELDS: Array<keyof CacheSums> = [
  "requests",
  "prompt",
  "cacheRead",
  "cacheWrite",
  "misses",
  "resent",
  "promptChangedMisses",
  "promptChangedResent",
  "idleMisses",
  "idleResent",
  "unexplainedMisses",
  "unexplainedResent",
]

function compareCache(stored: CacheSums, fresh: CacheSums): Array<string> {
  const problems: Array<string> = []
  for (const field of CACHE_FIELDS) {
    if (stored[field] !== fresh[field]) {
      problems.push(`cache ${field}: store ${stored[field]}, live ${fresh[field]}`)
    }
  }
  return problems
}
