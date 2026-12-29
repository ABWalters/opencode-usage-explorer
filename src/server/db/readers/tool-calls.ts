import type { Database } from "bun:sqlite"
import { breakdownOf } from "../../../model/tools/breakdown.ts"
import { buildCalls } from "../../../model/tools/build.ts"
import type { UnitFacts } from "../../../model/tools/build.ts"
import { pageOf } from "../../../model/tools/rank.ts"
import type { Call } from "../../../wire/tools.ts"
import type {
  CallsPage,
  CallsRequest,
  ToolBreakdown,
  ToolCallsRequest,
} from "../../../wire/tools.ts"
import { readMeta } from "./meta.ts"
import type { SessionMeta } from "./meta.ts"
import { createCallCache } from "./tools/cache.ts"
import { readToolRows } from "./tools/raw.ts"
import { readProviders, readStamp, readUsage } from "./tools/usage.ts"
import { sessionTree } from "./tree.ts"

/** Agent and depth of each session of the tree, in tree order (a parent precedes its children). */
function unitFacts(
  byId: Map<string, SessionMeta>,
  ids: Array<string>,
  providers: Map<string, string>,
): Array<UnitFacts> {
  const depth = new Map<string, number>([[ids[0] ?? "", 0]])
  for (const id of ids.slice(1)) {
    const parent = byId.get(id)?.parent_id ?? ""
    depth.set(id, (depth.get(parent) ?? 0) + 1)
  }
  return ids.map((id) => ({
    agent: byId.get(id)?.agent ?? "",
    depth: depth.get(id) ?? 0,
    provider: providers.get(id) ?? "",
  }))
}

/** Every call of the tree, built on the server: grouped, with estimated and exact tokens. */
function treeCalls(
  db: Database,
  meta: Array<SessionMeta>,
  root: string,
  ids: Array<string>,
): Array<Call> {
  const byId = new Map(meta.map((s) => [s.id, s]))
  const created = new Map(ids.map((id) => [id, byId.get(id)?.created ?? 0]))
  const data = { id: root, units: ids, calls: readToolRows(db, ids) }
  return buildCalls(data, unitFacts(byId, ids, readProviders(db, ids)), readUsage(db, ids, created))
}

/**
 * The tool calls of a session tree, as totals (`breakdown`) and as one ranked, filtered page
 * (`list`). Both read the same built calls, kept by a small cache keyed by the root session
 * (`cache.ts`), so opening the tab, paging and changing filters do not re-run the query.
 * `onBuild` is told each time the query runs (a test hook).
 */
export function createToolCalls(opts: { now?: () => number; onBuild?: () => void } = {}) {
  const cache = createCallCache(opts.now ?? Date.now)
  const callsOf = (db: Database, id: string): Array<Call> => {
    const meta = readMeta(db)
    if (!meta.some((s) => s.id === id)) {
      throw new Error(`Unknown session ${id}`)
    }
    const ids = sessionTree(meta, id)
    return cache.through(id, readStamp(db, ids), () => {
      opts.onBuild?.()
      return treeCalls(db, meta, id, ids)
    })
  }
  return {
    breakdown: (db: Database, req: ToolCallsRequest): ToolBreakdown =>
      breakdownOf(req.id, callsOf(db, req.id)),
    list: (db: Database, req: CallsRequest): CallsPage => pageOf(callsOf(db, req.id), req),
  }
}
