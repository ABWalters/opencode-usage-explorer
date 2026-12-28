import type { Database } from "bun:sqlite"
import { UNKNOWN_AGENT } from "../../../model/agent-key.ts"
import { bucketQuarters, rollUpTrees, sortUsage, treeGroups } from "../../../model/usage-groups.ts"
import type {
  CompactionSum,
  SessionRow,
  SessionSum,
  TimeBy,
  TokenTypes,
  TreeSum,
  UsageGroup,
} from "../../../model/usage-groups.ts"
import { QUARTER } from "../../../shared/time.ts"
import { tempScope } from "./query.ts"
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

/** The five token counts of the usable requests, as flat columns named after `TokenTypes`. */
const TOKEN_TYPES = `sum(r.input) AS input, sum(r.output) AS output, sum(r.reasoning) AS reasoning,
  sum(r.cache_read) AS cacheRead, sum(r.cache_write) AS cacheWrite`

/** The flat token columns of a query row, as `TokenTypes`. */
type TypeColumns = TokenTypes
const typesOf = ({ input, output, reasoning, cacheRead, cacheWrite }: TypeColumns): TokenTypes => ({
  input,
  output,
  reasoning,
  cacheRead,
  cacheWrite,
})

/** A quarter hour's sums, as the time groupings bucket them. */
type QuarterSum = {
  at: number
  requests: number
  tokens: number
  cost: number
  unpriced: number
  types: TokenTypes
}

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
  const rows = db
    .query(
      `SELECT ${KEY[by]} AS key, count(*) AS requests, ${TOKENS} AS tokens, sum(r.cost) AS cost,
        ${UNPRICED} AS unpriced, ${TOKEN_TYPES}
      FROM requests r ${join}
      WHERE ${IN_WINDOW}${tempScope(window, "r.session_id")}
      GROUP BY key`,
    )
    .all(window.from, window.to) as Array<Omit<UsageGroup, "types"> & TypeColumns>
  return rows.map(({ key, requests, tokens, cost, unpriced, ...types }) => ({
    key,
    requests,
    tokens,
    cost,
    unpriced,
    types: typesOf(types),
  }))
}

/** Tokens, recorded cost and unpriced requests per quarter hour in the window, for the day, week and month groupings. */
function sumsByQuarter(db: Database, window: Window): Array<QuarterSum> {
  return (
    db
      .query(
        `SELECT r.created / ${QUARTER} AS q, count(*) AS requests, ${TOKENS} AS tokens, sum(r.cost) AS cost,
          ${UNPRICED} AS unpriced, ${TOKEN_TYPES}
        FROM requests r WHERE ${IN_WINDOW}${tempScope(window, "r.session_id")} GROUP BY q`,
      )
      .all(window.from, window.to) as Array<
      { q: number; requests: number; tokens: number; cost: number; unpriced: number } & TypeColumns
    >
  ).map(({ q, requests, tokens, cost, unpriced, ...types }) => ({
    at: q * QUARTER,
    requests,
    tokens,
    cost,
    unpriced,
    types: typesOf(types),
  }))
}

/**
 * Each session's own sums in the window. A session with no usable request in it is absent. `started`
 * and `ended` are the first request's start and the last request's end (ms).
 */
export function sessionSums(db: Database, window: Window): Array<SessionSum> {
  const rows = db
    .query(
      `SELECT r.session_id AS id, count(*) AS requests, ${TOKENS} AS tokens, sum(r.cost) AS cost,
        sum(r.miss) AS misses,
        coalesce(sum(CASE WHEN r.miss = 1 THEN r.resent ELSE 0 END), 0) AS resent,
        ${UNPRICED} AS unpriced,
        ${TOKEN_TYPES},
        min(r.started) AS started,
        max(r.ended) AS ended,
        max(r.created) AS last
      FROM requests r WHERE ${IN_WINDOW}${tempScope(window, "r.session_id")} GROUP BY r.session_id`,
    )
    .all(window.from, window.to) as Array<Omit<SessionSum, "types"> & TypeColumns>
  return rows.map(({ input, output, reasoning, cacheRead, cacheWrite, ...sum }) => ({
    ...sum,
    types: typesOf({ input, output, reasoning, cacheRead, cacheWrite }),
  }))
}

/** The IDs of the sessions the store flagged as running in a system temp directory. */
export function tempSessionIds(db: Database): Set<string> {
  const rows = db.query("SELECT id FROM sessions WHERE temp = 1").all() as Array<{ id: string }>
  return new Set(rows.map((row) => row.id))
}

/**
 * How many sessions in system temp directories had usable requests in the window. Counted only
 * when the window leaves them out, so the reports can say how many they did not count.
 */
export function excludedTempSessions(db: Database, window: Window): number {
  const row = db
    .query(
      `SELECT count(DISTINCT r.session_id) AS n FROM requests r
      WHERE ${IN_WINDOW} AND r.session_id IN (SELECT id FROM sessions WHERE temp = 1)`,
    )
    .get(window.from, window.to) as { n: number }
  return row.n
}

/** Compactions in the window: their count, recorded cost and tokens. They are outside the usage totals. */
export function compactionTotals(db: Database, window: Window): CompactionSum {
  return db
    .query(
      `SELECT count(*) AS count, coalesce(sum(e.cost), 0) AS cost, coalesce(sum(e.tokens), 0) AS tokens
      FROM events e WHERE e.kind = 'compaction' AND e.created >= ? AND e.created <= ?${tempScope(window, "e.session_id")}`,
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
