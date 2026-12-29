import { existsSync } from "node:fs"
import { resolveConfig } from "../server/options.ts"
import { readTitles } from "../server/db/readers/store-source.ts"
import { readSessionToolCalls } from "../server/db/readers/tool-time.ts"
import type { RawReadOptions } from "../server/db/readers/tools/raw.ts"
import { readEventTexts } from "../server/db/readers/events-text.ts"
import { readTreeMessages } from "../server/db/readers/tree-messages.ts"
import type { EventText } from "../model/events.ts"
import type { TreeMessage } from "../model/turns.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
import { storeDir } from "../server/db/store/paths.ts"
import { openReadyStore, openSource, syncStore } from "../server/db/store/sync.ts"
import { dateAt, resolvePeriod } from "./period.ts"
import { databaseOption } from "./database-option.ts"
import type { ResolvedPeriod } from "./period.ts"

/** The period flags every store command reads. */
export type PeriodInput = {
  last?: string
  thisWeek?: boolean
  from?: string
  to?: string
  tz?: string
  all?: boolean
}

/** Store commands cover any period, so the 30-day limit of the plugin does not apply to them. */
const UNLIMITED = Number.POSITIVE_INFINITY

/** How many session IDs one title query names; well under SQLite's bound-parameter limit. */
const TITLE_BATCH = 500

/**
 * The period for a store command. `--all` runs from the first request the store holds, so the
 * printed dates are real; an empty store runs from today. Pass `first` as undefined to check the
 * arguments before any refresh, which then fails with exit 2 at once.
 */
export function storePeriod(input: PeriodInput, first: number | undefined, now: number) {
  const base = resolvePeriod(input, now, UNLIMITED)
  if (base.kind !== "all") {
    return base
  }
  const start = first ?? now
  const dated = resolvePeriod(
    { from: dateAt(start, base.timeZone), to: dateAt(now, base.timeZone), tz: base.timeZone },
    now,
    UNLIMITED,
  )
  return { ...dated, kind: "all" } satisfies ResolvedPeriod
}

/** The open usage store, as the store module hands it out. */
type Store = ReturnType<typeof openReadyStore>

/** Options that choose the store to read and whether to refresh it first. */
type StoreAccess = {
  sourcePath: string
  now: number
  noSync: boolean
  env?: Record<string, string | undefined>
}

/** Refreshes the store unless `noSync` is set, then opens it for reading. */
export function openForRead(access: StoreAccess): Store {
  const dir = storeDir(access.env ?? process.env)
  if (!access.noSync) {
    syncStore({ sourcePath: access.sourcePath, dir, rebuild: false, now: access.now })
  }
  return openReadyStore(access.sourcePath, dir)
}

/**
 * Checks the period first, so a bad period fails before any refresh, then resolves the database
 * named by `--database` and opens the store for a session command.
 */
export function openCommandStore(
  args: { period: PeriodInput; database?: string; noSync: boolean },
  now: number,
  env: Record<string, string | undefined>,
) {
  storePeriod(args.period, undefined, now)
  const config = resolveConfig({ database: databaseOption(args.database) })
  const store = openForRead({ sourcePath: config.path, now, noSync: args.noSync, env })
  return { config, store }
}

/** Runs `read` inside one read transaction, so a concurrent refresh cannot split its figures. */
export function inSnapshot<T>(store: Store, read: () => T): T {
  store.run("BEGIN")
  try {
    return read()
  } finally {
    store.run("COMMIT")
  }
}

/**
 * The tool calls of the given sessions in a range, read live: the store keeps no tool rows. Without
 * a source file there are no calls, so a command with `--no-sync` on an empty setup still answers.
 */
export function liveToolCalls(
  sourcePath: string,
  ids: Array<string>,
  range: { from: number; to: number },
  options: RawReadOptions = {},
): Array<SessionToolCall> {
  if (ids.length === 0 || !existsSync(sourcePath)) {
    return []
  }
  const source = openSource(sourcePath)
  try {
    return readSessionToolCalls(source, ids, range, options)
  } finally {
    source.close()
  }
}

/**
 * The user, assistant and compaction messages of the given sessions, read live, in order. Turns
 * need the whole tree, so no period is given: a turn's start can lie before the period.
 */
export function liveTreeMessages(sourcePath: string, ids: Array<string>): Array<TreeMessage> {
  if (ids.length === 0 || !existsSync(sourcePath)) {
    return []
  }
  const source = openSource(sourcePath)
  try {
    return readTreeMessages(source, ids)
  } finally {
    source.close()
  }
}

/**
 * Session titles, read live from OpenCode for the IDs a command prints. A missing title is absent
 * from the map, so the caller shows the ID instead. Titles are never stored.
 */
export function liveTitles(sourcePath: string, ids: Array<string>): Map<string, string> {
  const titles = new Map<string, string>()
  if (ids.length === 0 || !existsSync(sourcePath)) {
    return titles
  }
  const source = openSource(sourcePath)
  try {
    for (let start = 0; start < ids.length; start += TITLE_BATCH) {
      for (const [id, title] of readTitles(source, ids.slice(start, start + TITLE_BATCH))) {
        titles.set(id, title)
      }
    }
  } finally {
    source.close()
  }
  return titles
}

/**
 * The user and assistant text of the given sessions in a range, read live and masked. Text is
 * never stored, so it is read only when a command prints it.
 */
export function liveEventTexts(
  sourcePath: string,
  ids: Array<string>,
  range: { from: number; to: number },
  max: number | null,
): Array<EventText> {
  if (ids.length === 0 || !existsSync(sourcePath)) {
    return []
  }
  const source = openSource(sourcePath)
  try {
    return readEventTexts(source, ids, range, max)
  } finally {
    source.close()
  }
}
