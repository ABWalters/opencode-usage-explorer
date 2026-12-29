import type { Database } from "bun:sqlite"
import { forkStarts } from "./tool-time.ts"

/** Sessions read per query, which keeps each IN list well under SQLite's parameter limit. */
const BATCH = 400

/** What a read gets for one batch: its IDs, the `?` marks for an IN list, and each fork's start. */
type Batch = { ids: Array<string>; marks: string; forks: Map<string, number> }

/**
 * Runs `read` over the session IDs in batches of 400 and joins what it returns, in batch order.
 * A fork's start is passed with its batch, so a reader can leave out its copied messages.
 */
export function readInBatches<T>(
  db: Database,
  ids: Array<string>,
  read: (batch: Batch) => Array<T>,
): Array<T> {
  const out: Array<T> = []
  for (let start = 0; start < ids.length; start += BATCH) {
    const batchIds = ids.slice(start, start + BATCH)
    const marks = batchIds.map(() => "?").join(",")
    out.push(...read({ ids: batchIds, marks, forks: forkStarts(db, batchIds) }))
  }
  return out
}
