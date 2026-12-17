import type { Call } from "../../../../wire/tools.ts"
import { MINUTE } from "../../../../shared/time.ts"

/** A few trees at a time: the open session, and the one or two before it. */
const CACHE_TREES = 4
/** How long a built tree stays, even when its stamp still matches. */
export const CACHE_TTL_MS = MINUTE

type Entry = { stamp: string; at: number; calls: Array<Call> }

/**
 * A tiny LRU of built call lists, keyed by root session. Paging and filter changes read the same
 * list, so they do not re-run the query. An entry is used only while its stamp (the tree's message
 * fingerprint, see `readStamp`) still matches and it is younger than the TTL. Holds only what the
 * calls already hold: labels already masked by the server.
 */
export function createCallCache(now: () => number) {
  const entries = new Map<string, Entry>()
  return {
    /** The calls for `key` when still valid, else `build()`, kept as the newest entry. */
    through(key: string, stamp: string, build: () => Array<Call>): Array<Call> {
      const hit = entries.get(key)
      if (hit && hit.stamp === stamp && now() - hit.at < CACHE_TTL_MS) {
        entries.delete(key)
        entries.set(key, hit)
        return hit.calls
      }
      const calls = build()
      entries.delete(key)
      entries.set(key, { stamp, at: now(), calls })
      while (entries.size > CACHE_TREES) {
        entries.delete(entries.keys().next().value as string)
      }
      return calls
    },
  }
}
