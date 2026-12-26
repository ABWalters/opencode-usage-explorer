import type { Database } from "bun:sqlite"
import { UNKNOWN_AGENT } from "../../../model/agent-key.ts"
import { bucketQuarters, rollUpTrees, sortUsage, treeGroups } from "../../../model/usage-groups.ts"
import type {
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

const KEY: Record<KeyedBy, string> = {
  model: "r.provider || '/' || r.model",
  agent: `CASE WHEN r.agent = '' THEN '${UNKNOWN_AGENT}' ELSE r.agent END`,
  project: `coalesce(s.project, '${UNKNOWN_PROJECT}')`,
}

/** Tokens and recorded cost per model, agent or project in the window. */
function sumsBy(db: Database, by: KeyedBy, window: Window): Array<UsageGroup> {
  const join = by === "project" ? "JOIN sessions s ON s.id = r.session_id" : ""
  return db
    .query(
      `SELECT ${KEY[by]} AS key, ${TOKENS} AS tokens, sum(r.cost) AS cost
      FROM requests r ${join}
      WHERE ${IN_WINDOW}
      GROUP BY key`,
    )
    .all(window.from, window.to) as Array<UsageGroup>
}

/** Tokens and recorded cost per quarter hour in the window, for the day, week and month groupings. */
function sumsByQuarter(
  db: Database,
  window: Window,
): Array<{ at: number; tokens: number; cost: number }> {
  return (
    db
      .query(
        `SELECT r.created / ${QUARTER} AS q, ${TOKENS} AS tokens, sum(r.cost) AS cost
        FROM requests r WHERE ${IN_WINDOW} GROUP BY q`,
      )
      .all(window.from, window.to) as Array<{ q: number; tokens: number; cost: number }>
  ).map((row) => ({ at: row.q * QUARTER, tokens: row.tokens, cost: row.cost }))
}

/** Each session's own sums in the window. A session with no usable request in it is absent. */
export function sessionSums(db: Database, window: Window): Array<SessionSum> {
  return db
    .query(
      `SELECT r.session_id AS id, count(*) AS requests, ${TOKENS} AS tokens, sum(r.cost) AS cost,
        sum(r.miss) AS misses,
        coalesce(sum(CASE WHEN r.miss = 1 THEN r.resent ELSE 0 END), 0) AS resent,
        max(r.created) AS last
      FROM requests r WHERE ${IN_WINDOW} GROUP BY r.session_id`,
    )
    .all(window.from, window.to) as Array<SessionSum>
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
