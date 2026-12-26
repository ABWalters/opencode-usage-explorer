import type { MissReason } from "./cache-rule.ts"

/**
 * Column sums for one group of requests, as the store's SQL adds them up. The sums hold no rule:
 * the miss flags and re-sent tokens were saved per request when the session loaded.
 */
export type CacheSums = {
  key: string
  /** Set when some request in the group comes from a provider whose rows are approximate. */
  approximate: boolean
  requests: number
  prompt: number
  cacheRead: number
  cacheWrite: number
  misses: number
  resent: number
  promptChangedMisses: number
  promptChangedResent: number
  idleMisses: number
  idleResent: number
  unexplainedMisses: number
  unexplainedResent: number
}

export type ReasonTotals = { misses: number; resentTokens: number }

export type CacheTotals = {
  requests: number
  promptTokens: number
  cacheReadTokens: number
  /** Null when there is no cache data at all, which is not the same as 0%. */
  hitRate: number | null
  misses: number
  resentTokens: number
  reasons: Record<MissReason, ReasonTotals>
  approximate: boolean
}

export type CacheGroup = CacheTotals & { key: string }

export function totalsOf(sums: CacheSums): CacheTotals {
  const noCacheData = sums.cacheRead + sums.cacheWrite === 0
  return {
    requests: sums.requests,
    promptTokens: sums.prompt,
    cacheReadTokens: sums.cacheRead,
    hitRate: noCacheData || sums.prompt === 0 ? null : sums.cacheRead / sums.prompt,
    misses: sums.misses,
    resentTokens: sums.resent,
    reasons: {
      "prompt-changed": {
        misses: sums.promptChangedMisses,
        resentTokens: sums.promptChangedResent,
      },
      idle: { misses: sums.idleMisses, resentTokens: sums.idleResent },
      unexplained: { misses: sums.unexplainedMisses, resentTokens: sums.unexplainedResent },
    },
    approximate: sums.approximate,
  }
}

function groupOf(sums: CacheSums): CacheGroup {
  return { key: sums.key, ...totalsOf(sums) }
}

/** Groups sorted by re-sent tokens, the number that leads, then by key. Cut to `limit` rows. */
export function sortGroups(
  sums: Array<CacheSums>,
  limit: number,
): { groups: Array<CacheGroup>; rows: number; truncated: boolean } {
  const all = sums
    .map(groupOf)
    .sort((a, b) => b.resentTokens - a.resentTokens || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return {
    groups: all.slice(0, limit),
    rows: all.length,
    truncated: all.length > limit,
  }
}
