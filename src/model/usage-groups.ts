import { localTimeAt, zoneOf } from "./zone.ts"

/**
 * Grouping rules for the CLI's usage answers, shared by `usage`, `sessions` and `session`. Every
 * input is a plain sum from the store; nothing here reads a rule about what counts as usage.
 */

/** The five token counts of a group. `tokens` is their sum (reasoning counts with output). */
export type TokenTypes = {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}

const NO_TOKEN_TYPES: TokenTypes = {
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
}

/** The sum of two groups' token counts, type by type. */
const addTokenTypes = (a: TokenTypes, b: TokenTypes): TokenTypes => ({
  input: a.input + b.input,
  output: a.output + b.output,
  reasoning: a.reasoning + b.reasoning,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
})

/**
 * One group of usage: its key, and the tokens, recorded cost and unpriced requests in it. An
 * unpriced request has tokens and a recorded cost of 0, so its $0 is not a free request.
 */
export type UsageGroup = {
  key: string
  /** Usable requests in the group. */
  requests: number
  tokens: number
  cost: number
  unpriced: number
  types: TokenTypes
}

/** The time groupings: a local calendar day, a week (from its Monday), or a month. */
export type TimeBy = "day" | "week" | "month"

/** A session's own sums in the window. `started` and `ended` are ms, from its first and last request. */
export type SessionSum = {
  id: string
  requests: number
  tokens: number
  cost: number
  misses: number
  resent: number
  unpriced: number
  types: TokenTypes
  started: number
  ended: number
  last: number
}

/** Compactions in a window: how many, and their recorded cost and tokens. Kept apart from usage totals. */
export type CompactionSum = { count: number; cost: number; tokens: number }

/** Compactions as the JSON reports name them: the count, recorded USD and tokens. */
export const compactionJson = (sum: CompactionSum) => ({
  count: sum.count,
  recordedUsd: sum.cost,
  tokens: sum.tokens,
})

/** A session as stored: its parent, project and creation time, for rolling up and ordering. */
export type SessionRow = {
  id: string
  parentId: string | null
  project: string | null
  created: number
}

/** One session tree: the root and everything it delegated, summed. */
export type TreeSum = {
  root: string
  project: string | null
  requests: number
  tokens: number
  cost: number
  misses: number
  resent: number
  unpriced: number
  types: TokenTypes
  last: number
}

/** Largest tokens first, then ascending key: the order every grouped report uses. */
export function sortUsage<T extends { key: string; tokens: number }>(rows: Array<T>): Array<T> {
  return [...rows].sort((a, b) => b.tokens - a.tokens || compareText(a.key, b.key))
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** The local calendar date (YYYY-MM-DD) of an instant in a zone. */
export function localDate(ms: number, tz: string | undefined): string {
  return localTimeAt(ms, zoneOf(tz).timeZone).date
}

/** The Monday that starts the ISO week holding `date` (YYYY-MM-DD), as YYYY-MM-DD. */
function mondayOf(date: string): string {
  const [year, month, day] = date.split("-").map(Number)
  const weekday = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)).getUTCDay()
  const back = (weekday + 6) % 7
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) - back))
    .toISOString()
    .slice(0, 10)
}

/** The bucket label of a local date for a time grouping: the day, its Monday, or the month. */
function bucketOf(by: TimeBy, date: string): string {
  if (by === "day") {
    return date
  }
  if (by === "week") {
    return mondayOf(date)
  }
  return date.slice(0, 7)
}

/**
 * Sums quarter-hour rows into local day, week or month buckets. A quarter never straddles
 * midnight, so each row lands in exactly one bucket.
 */
export function bucketQuarters(
  rows: Array<{
    at: number
    requests: number
    tokens: number
    cost: number
    unpriced: number
    types: TokenTypes
  }>,
  by: TimeBy,
  tz: string | undefined,
): Array<UsageGroup> {
  const buckets = new Map<string, UsageGroup>()
  for (const row of rows) {
    const key = bucketOf(by, localDate(row.at, tz))
    const group = buckets.get(key) ?? {
      key,
      requests: 0,
      tokens: 0,
      cost: 0,
      unpriced: 0,
      types: NO_TOKEN_TYPES,
    }
    group.requests += row.requests
    group.tokens += row.tokens
    group.cost += row.cost
    group.unpriced += row.unpriced
    group.types = addTokenTypes(group.types, row.types)
    buckets.set(key, group)
  }
  return sortUsage([...buckets.values()])
}

/** Each session's root: the first ancestor with no parent the store knows, or the session. */
export function rootOf(id: string, parents: Map<string, string | null>): string {
  const seen = new Set<string>()
  let current = id
  while (!seen.has(current)) {
    seen.add(current)
    const parent = parents.get(current)
    if (!parent || !parents.has(parent)) {
      break
    }
    current = parent
  }
  return current
}

/**
 * Rolls each session's sums up into its tree. A session with no stored row is its own root. A
 * tree appears once, with the project of its root.
 */
export function rollUpTrees(sessions: Array<SessionRow>, sums: Array<SessionSum>): Array<TreeSum> {
  const parents = new Map(sessions.map((session) => [session.id, session.parentId]))
  const projects = new Map(sessions.map((session) => [session.id, session.project]))
  const trees = new Map<string, TreeSum>()
  for (const sum of sums) {
    const root = rootOf(sum.id, parents)
    const tree = trees.get(root) ?? {
      root,
      project: projects.get(root) ?? null,
      requests: 0,
      tokens: 0,
      cost: 0,
      misses: 0,
      resent: 0,
      unpriced: 0,
      types: NO_TOKEN_TYPES,
      last: 0,
    }
    tree.types = addTokenTypes(tree.types, sum.types)
    tree.requests += sum.requests
    tree.tokens += sum.tokens
    tree.cost += sum.cost
    tree.misses += sum.misses
    tree.resent += sum.resent
    tree.unpriced += sum.unpriced
    tree.last = Math.max(tree.last, sum.last)
    trees.set(root, tree)
  }
  return [...trees.values()]
}

/** Trees as usage groups, keyed by the root session's ID. */
export function treeGroups(trees: Array<TreeSum>): Array<UsageGroup> {
  return sortUsage(
    trees.map((tree) => ({
      key: tree.root,
      requests: tree.requests,
      tokens: tree.tokens,
      cost: tree.cost,
      unpriced: tree.unpriced,
      types: tree.types,
    })),
  )
}
