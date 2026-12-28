import type { Database } from "bun:sqlite"
import { readSessionRows, readSourceSessions } from "../readers/store-source.ts"
import type { SourceRow, SourceSession } from "../readers/store-source.ts"
import { modelKey } from "../../../model/model-key.ts"
import { isTempDirectory } from "../../../model/temp-dirs.ts"
import { judgeSession } from "../../../model/cache-rule.ts"
import type { Item, Judgment, Notice } from "../../../model/cache-rule.ts"
import { ensureSchema } from "./schema.ts"

export type RefreshResult = {
  rebuilt: boolean
  /** Sessions read again, whether new or changed. */
  loaded: number
  /** Sessions the source no longer has, removed from the store. */
  removed: number
  sessions: number
  requests: number
  events: number
}

type Stored = Pick<
  SourceSession,
  | "parentId"
  | "project"
  | "directory"
  | "forked"
  | "created"
  | "fpMessages"
  | "fpMaxSeq"
  | "fpMessageUpdated"
  | "fpParts"
  | "fpPartUpdated"
>

/**
 * Brings the store up to date with the source, inside the caller's write transaction. A session
 * whose fingerprint or parent, fork or creation time changed is read again in full; a session
 * the source no longer has is removed. The fingerprint is read before the session's rows, so a
 * change made while the session loads is seen by the next refresh.
 */
export function refreshStore(
  store: Database,
  source: Database,
  opts: { sourcePath: string; rebuild: boolean; now: number },
): RefreshResult {
  const rebuilt = ensureSchema(store, opts.sourcePath, opts.rebuild)
  const stored = new Map(
    (store.query("SELECT * FROM sessions").all() as Array<Record<string, unknown>>).map((row) => [
      String(row.id),
      storedOf(row),
    ]),
  )
  const current = readSourceSessions(source)
  const present = new Set<string>()
  let loaded = 0
  for (const session of current) {
    present.add(session.id)
    if (!sameAsStored(session, stored.get(session.id))) {
      loadSession(store, source, session)
      loaded++
    }
  }
  let removed = 0
  for (const id of stored.keys()) {
    if (!present.has(id)) {
      deleteSession(store, id)
      removed++
    }
  }
  store.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('synced_at', ?)", [String(opts.now)])
  return {
    rebuilt,
    loaded,
    removed,
    ...counts(store),
  }
}

function storedOf(row: Record<string, unknown>): Stored {
  return {
    parentId: (row.parent_id as string | null) ?? null,
    project: (row.project as string | null) ?? null,
    directory: String(row.directory ?? ""),
    forked: Number(row.forked),
    created: Number(row.created),
    fpMessages: Number(row.fp_messages),
    fpMaxSeq: row.fp_max_seq === null ? null : Number(row.fp_max_seq),
    fpMessageUpdated: row.fp_message_updated === null ? null : Number(row.fp_message_updated),
    fpParts: Number(row.fp_parts),
    fpPartUpdated: row.fp_part_updated === null ? null : Number(row.fp_part_updated),
  }
}

function sameAsStored(session: SourceSession, stored: Stored | undefined): boolean {
  return (
    stored !== undefined &&
    stored.parentId === session.parentId &&
    stored.project === session.project &&
    stored.directory === session.directory &&
    stored.forked === session.forked &&
    stored.created === session.created &&
    stored.fpMessages === session.fpMessages &&
    stored.fpMaxSeq === session.fpMaxSeq &&
    stored.fpMessageUpdated === session.fpMessageUpdated &&
    stored.fpParts === session.fpParts &&
    stored.fpPartUpdated === session.fpPartUpdated
  )
}

function deleteSession(store: Database, id: string) {
  store.run("DELETE FROM requests WHERE session_id = ?", [id])
  store.run("DELETE FROM events WHERE session_id = ?", [id])
  store.run("DELETE FROM sessions WHERE id = ?", [id])
}

/** Replaces one session completely: its requests and events, judged together, and its fingerprint. */
function loadSession(store: Database, source: Database, session: SourceSession) {
  deleteSession(store, session.id)
  const rows = readSessionRows(source, session.id)
  const items: Array<Item> = []
  for (const row of rows) {
    if (row.type === "assistant") {
      if (isUsable(row)) {
        items.push({
          kind: "turn",
          seq: row.seq,
          turn: {
            start: row.started,
            model: modelKey(row.provider ?? "", row.model ?? ""),
            variant: row.variant,
            finish: row.finish,
            input: row.input,
            cacheRead: row.cacheRead,
            cacheWrite: row.cacheWrite,
          },
        })
      }
    } else if (row.notice !== null) {
      items.push({ kind: "notice", seq: row.seq, notice: row.notice as Notice })
      // A fork's copies of its parent's notices are not its own events, as with its messages.
      if (row.copied === 0) {
        store
          .query(
            `INSERT INTO events (session_id, seq, kind, message_id, provider, model, created, ended,
              cost, tokens) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            session.id,
            row.seq,
            row.notice,
            row.messageId,
            row.provider,
            row.model,
            row.created,
            Math.max(row.created, row.ended),
            row.cost,
            row.input + row.output + row.reasoning + row.cacheRead + row.cacheWrite,
          )
      }
    }
  }
  const judged = new Map<number, Judgment>(
    judgeSession(items, session.parentId !== null).map((j) => [j.seq, j]),
  )
  const insert = store.query(
    `INSERT INTO requests (session_id, seq, message_id, created, started, ended, provider, model,
        variant, agent, finish, input, output, reasoning, cache_read, cache_write, cost, counted,
        usable, miss, reason, trigger, resent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const row of rows) {
    if (row.type !== "assistant") {
      continue
    }
    const usable = isUsable(row)
    const judgment = judged.get(row.seq)
    insert.run(
      session.id,
      row.seq,
      row.messageId,
      row.created,
      row.started,
      Math.max(row.started, row.ended),
      row.provider,
      row.model,
      row.variant,
      row.agent,
      row.finish,
      row.input,
      row.output,
      row.reasoning,
      row.cacheRead,
      row.cacheWrite,
      row.cost,
      row.counted,
      usable ? 1 : 0,
      judgment?.miss ? 1 : 0,
      judgment?.reason ?? null,
      judgment?.trigger ?? null,
      judgment?.resent ?? 0,
    )
  }
  store
    .query(
      `INSERT INTO sessions (id, parent_id, project, directory, temp, forked, created, fp_messages,
        fp_max_seq, fp_message_updated, fp_parts, fp_part_updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      session.id,
      session.parentId,
      session.project,
      session.directory,
      isTempDirectory(session.directory) ? 1 : 0,
      session.forked,
      session.created,
      session.fpMessages,
      session.fpMaxSeq,
      session.fpMessageUpdated,
      session.fpParts,
      session.fpPartUpdated,
    )
}

/**
 * A usable request is one the usage totals count, with tokens and a named model. Only these
 * take part in the cache rule; the others are stored with `usable = 0`.
 */
function isUsable(row: SourceRow): boolean {
  return row.counted === 1 && row.hasTokens === 1 && row.provider !== null && row.model !== null
}

function counts(store: Database) {
  const count = (sql: string) => (store.query(sql).get() as { n: number }).n
  return {
    sessions: count("SELECT count(*) AS n FROM sessions"),
    requests: count("SELECT count(*) AS n FROM requests"),
    events: count("SELECT count(*) AS n FROM events"),
  }
}
