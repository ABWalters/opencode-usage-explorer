import type { Database } from "bun:sqlite"
import { UNKNOWN_AGENT } from "../../../model/agent-key.ts"
import { bucketQuarters, rollUpTrees, sortUsage, treeGroups } from "../../../model/usage-groups.ts"
import type {
  CompactionSum,
  SessionRow,
  SessionSum,
  TimeBy,
  TreeSum,
  UsageGroup,
} from "../../../model/usage-groups.ts"
import { QUARTER } from "../../../shared/time.ts"
import type { Window } from "./query.ts"

/** The project label for a session whose project row is missing. */
const UNKNOWN_PROJECT = "unknown"

/** The groupings that sum requests by one column or join. Trees and time buckets are separate. */
type KeyedBy = "model" | "agent" | "project"

/**
 * Tokens as the usage reads add them: the five counts. The rule is not restated here: the stored
 * counts were clamped when each session loaded.
 */
const TOKENS = "sum(r.input + r.output + r.reasoning + r.cache_read + r.cache_write)"

/** Usable requests in the window. Both ends are included, as the usage reads include them. */
const IN_WINDOW = "r.usable = 1 AND r.created >= ? AND r.created <= ?"

/**
 * Requests with tokens but no recorded cost. Their $0 is not a free request, so they are counted
 * apart. A usable request always has a model, so only the cost and the tokens decide this.
 */
const UNPRICED = `sum(CASE WHEN r.cost = 0
    AND r.input + r.output + r.reasoning + r.cache_read + r.cache_write > 0 THEN 1 ELSE 0 END)`

const KEY: Record<KeyedBy, string> = {
  model: "r.provider || '/' || r.model",
  agent: `CASE WHEN r.agent = '' THEN '${UNKNOWN_AGENT}' ELSE r.agent END`,
  project: `coalesce(s.project, '${UNKNOWN_PROJECT}')`,
}

/** Tokens, recorded cost and unpriced requests per model, agent or project in the window. */
function sumsBy(db: Database, by: KeyedBy, window: Window): Array<UsageGroup> {
  const join = by === "project" ? "JOIN sessions s ON s.id = r.session_id" : ""
  return db
    .query(
      `SELECT ${KEY[by]} AS key, ${TOKENS} AS tokens, sum(r.cost) AS cost, ${UNPRICED} AS unpriced
      FROM requests r ${join}
      WHERE ${IN_WINDOW}
      GROUP BY key`,
    )
    .all(window.from, window.to) as Array<UsageGroup>
}

/** Tokens, recorded cost and unpriced requests per quarter hour in the window, for the day, week and month groupings. */
function sumsByQuarter(
  db: Database,
  window: Window,
): Array<{ at: number; tokens: number; cost: number; unpriced: number }> {
  return (
    db
      .query(
        `SELECT r.created / ${QUARTER} AS q, ${TOKENS} AS tokens, sum(r.cost) AS cost,
          ${UNPRICED} AS unpriced
        FROM requests r WHERE ${IN_WINDOW} GROUP BY q`,
      )
      .all(window.from, window.to) as Array<{
      q: number
      tokens: number
      cost: number
      unpriced: number
    }>
  ).map((row) => ({
    at: row.q * QUARTER,
    tokens: row.tokens,
    cost: row.cost,
    unpriced: row.unpriced,
  }))
}

/**
 * Each session's own sums in the window. A session with no usable request in it is absent. `started`
 * and `ended` are the first request's start and the last request's end (ms).
 */
export function sessionSums(db: Database, window: Window): Array<SessionSum> {
  return db
    .query(
      `SELECT r.session_id AS id, count(*) AS requests, ${TOKENS} AS tokens, sum(r.cost) AS cost,
        sum(r.miss) AS misses,
        coalesce(sum(CASE WHEN r.miss = 1 THEN r.resent ELSE 0 END), 0) AS resent,
        ${UNPRICED} AS unpriced,
        min(r.started) AS started,
        max(r.ended) AS ended,
        max(r.created) AS last
      FROM requests r WHERE ${IN_WINDOW} GROUP BY r.session_id`,
    )
    .all(window.from, window.to) as Array<SessionSum>
}

/** Compactions in the window: their count, recorded cost and tokens. They are outside the usage totals. */
export function compactionTotals(db: Database, window: Window): CompactionSum {
  return db
    .query(
      `SELECT count(*) AS count, coalesce(sum(e.cost), 0) AS cost, coalesce(sum(e.tokens), 0) AS tokens
      FROM events e WHERE e.kind = 'compaction' AND e.created >= ? AND e.created <= ?`,
    )
    .get(window.from, window.to) as CompactionSum
}

/** Every stored session: its parent, project and creation time. Used to roll sums up into trees. */
export function sessionRows(db: Database): Array<SessionRow> {
  return db
    .query("SELECT id, parent_id AS parentId, project, created FROM sessions")
    .all() as Array<SessionRow>
}

/** The session trees with usage in the window, each with its root's project. */
export function treesIn(db: Database, window: Window): Array<TreeSum> {
  return rollUpTrees(sessionRows(db), sessionSums(db, window))
}

/**
 * The usage groups for one grouping. `tree` groups by session tree (the root's ID), so a
 * subagent's usage counts under the session that delegated it. `day`, `week` and `month` are local
 * dates in `tz`.
 */
export function groupsBy(
  db: Database,
  by: KeyedBy | "tree" | TimeBy,
  window: Window,
  tz: string | undefined,
): Array<UsageGroup> {
  if (by === "tree") {
    return treeGroups(treesIn(db, window))
  }
  if (by === "day" || by === "week" || by === "month") {
    return bucketQuarters(sumsByQuarter(db, window), by, tz)
  }
  return sortUsage(sumsBy(db, by, window))
}
