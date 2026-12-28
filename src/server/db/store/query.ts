import type { Database } from "bun:sqlite"
import { UNKNOWN_AGENT } from "../../../model/agent-key.ts"
import type { CacheSums } from "../../../model/cache-report.ts"

/**
 * The time range, both ends included, in ms. Matches the usage reads' message time. `excludeTemp`
 * leaves out sessions that ran in a system temp directory; the CLI sets it unless told otherwise.
 */
export type Window = { from: number; to: number; excludeTemp?: boolean }

/** The condition that leaves out temp sessions on `column` (a session ID), when the window asks. */
export function tempScope(window: Window, column: string): string {
  return window.excludeTemp === true
    ? ` AND ${column} NOT IN (SELECT id FROM sessions WHERE temp = 1)`
    : ""
}

export type CacheGroupBy = "model" | "agent" | "session" | "trigger"

const KEY: Record<CacheGroupBy, string> = {
  model: "provider || '/' || model",
  agent: "CASE WHEN agent = '' THEN ? ELSE agent END",
  session: "session_id",
  trigger: "trigger",
}

/** The condition that selects misses, optionally for one reason. Only constants reach it. */
function missWhere(reason?: string): string {
  return reason === undefined ? "miss = 1" : `miss = 1 AND reason = '${reason}'`
}

/** A sum that is 0, not NULL, when no row matches: an empty period must still print numbers. */
const total = (expr: string) => `coalesce(sum(${expr}), 0)`
const sumResent = (reason?: string) =>
  total(`CASE WHEN ${missWhere(reason)} THEN resent ELSE 0 END`)
const sumMisses = (reason?: string) => total(`CASE WHEN ${missWhere(reason)} THEN 1 ELSE 0 END`)

/**
 * Column sums of the usable requests in the window, grouped by one key or not at all. Re-sent
 * tokens are summed over misses only, the same as the miss counts. The rule is not restated: the
 * miss flags and reasons were saved when each session loaded.
 */
function sumsSql(keyExpr: string | undefined, window: Window): string {
  return `SELECT ${keyExpr ? `${keyExpr} AS key` : "NULL AS key"},
    ${ANY_APPROXIMATE} AS approximate,
    count(*) AS requests,
    ${total("input + cache_read + cache_write")} AS prompt,
    ${total("cache_read")} AS cacheRead,
    ${total("cache_write")} AS cacheWrite,
    ${sumMisses()} AS misses,
    ${sumResent()} AS resent,
    ${sumMisses("prompt-changed")} AS promptChangedMisses,
    ${sumResent("prompt-changed")} AS promptChangedResent,
    ${sumMisses("idle")} AS idleMisses,
    ${sumResent("idle")} AS idleResent,
    ${sumMisses("unexplained")} AS unexplainedMisses,
    ${sumResent("unexplained")} AS unexplainedResent
  FROM requests
  WHERE usable = 1 AND created >= ? AND created <= ?${tempScope(window, "session_id")}`
}

type RawSums = Omit<CacheSums, "approximate"> & { approximate: number }

const toSums = (row: RawSums): CacheSums => ({ ...row, approximate: row.approximate === 1 })

/**
 * Whether any request in the sums comes from claude-agent, whose rows add up several calls. A
 * group is approximate when it holds such a row, whatever the grouping key.
 */
const ANY_APPROXIMATE = "max(provider = 'claude-agent')"

export function cacheTotal(db: Database, window: Window): CacheSums {
  const row = db.query(sumsSql(undefined, window)).get(window.from, window.to) as RawSums
  return toSums(row)
}

/** Groups by one key; each group is approximate when any of its rows is from claude-agent. */
export function cacheGroups(db: Database, groupBy: CacheGroupBy, window: Window): Array<CacheSums> {
  const sql = `${sumsSql(KEY[groupBy], window)} GROUP BY key`
  const params: Array<string | number> =
    groupBy === "agent" ? [UNKNOWN_AGENT, window.from, window.to] : [window.from, window.to]
  return (db.query(sql).all(...params) as Array<RawSums>).map(toSums)
}

/** Usage per model in the window, as the usage reads count it: tokens and recorded cost. */
export function usageByModel(
  db: Database,
  window: Window,
): Array<{ key: string; tokens: number; cost: number }> {
  return db
    .query(
      `SELECT provider || '/' || model AS key,
        sum(input + output + reasoning + cache_read + cache_write) AS tokens, sum(cost) AS cost
      FROM requests WHERE usable = 1 AND created >= ? AND created <= ? GROUP BY key`,
    )
    .all(window.from, window.to) as Array<{ key: string; tokens: number; cost: number }>
}

/** The earliest request the store holds, or undefined when it holds none. */
export function firstCreated(db: Database): number | undefined {
  const row = db.query("SELECT min(created) AS first FROM requests WHERE usable = 1").get() as {
    first: number | null
  }
  return row.first ?? undefined
}
