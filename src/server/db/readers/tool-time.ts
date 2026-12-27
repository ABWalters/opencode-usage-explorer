import type { Database } from "bun:sqlite"
import type { ToolCallRow } from "../../../model/tools/types.ts"
import { readToolRows } from "./tools/raw.ts"

/** Sessions read per query, which keeps each IN list well under SQLite's parameter limit. */
const BATCH = 400

/** A tool call and the session that made it. */
export type SessionToolCall = ToolCallRow & { session: string }

/**
 * The tool calls of the given sessions that were created in `[from, to]` (ms), each tagged with its
 * session. Reads the same rows as the tool-call tab, with secrets masked and labels cut.
 */
export function readSessionToolCalls(
  db: Database,
  ids: Array<string>,
  range: { from: number; to: number },
): Array<SessionToolCall> {
  const calls: Array<SessionToolCall> = []
  for (let start = 0; start < ids.length; start += BATCH) {
    const batch = ids.slice(start, start + BATCH)
    for (const row of readToolRows(db, batch)) {
      if (row.at >= range.from && row.at <= range.to) {
        calls.push({ ...row, session: batch[row.u] ?? "" })
      }
    }
  }
  return calls
}
