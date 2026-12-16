import type { Database } from "bun:sqlite"
import { type Range, usageSlices } from "../usage-days.ts"
import { readMeta, type SessionMeta } from "./meta.ts"

/** One session's usage with one model, in some range. `first`/`last` are message times, ms. */
export type SessionModelRow = {
  sid: string
  model: string
  tokens: number
  cost: number
  first: number
  last: number
}

export type SessionUsage = { rows: SessionModelRow[]; meta: SessionMeta[] }

/**
 * The usage in `range` per session and model, with the session list. The list is read live on
 * every call, so the main thread can follow a session to its root without a cached map.
 */
export async function readSessionUsage(db: Database, range: Range): Promise<SessionUsage> {
  const sums = new Map<string, SessionModelRow>()
  for (const s of await usageSlices(db, range)) {
    const key = `${s.sid}|${s.model}`
    const row = sums.get(key) ?? {
      sid: s.sid,
      model: s.model,
      tokens: 0,
      cost: 0,
      first: s.first,
      last: s.last,
    }
    row.tokens += s.input + s.output + s.reasoning + s.cacheRead + s.cacheWrite
    row.cost += s.cost
    row.first = Math.min(row.first, s.first)
    row.last = Math.max(row.last, s.last)
    sums.set(key, row)
  }
  return { rows: [...sums.values()], meta: readMeta(db) }
}
