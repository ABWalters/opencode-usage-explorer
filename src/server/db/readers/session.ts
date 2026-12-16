import { modelKey } from "../../../model/model-key.ts"
import type { Database } from "bun:sqlite"
import type { Dataset, Row, SessionInfo } from "../../../model/dataset.ts"
import type { Rate } from "../../../wire/shared.ts"
import type { SessionRequest } from "../../../wire/session.ts"
import { readMeta, type SessionMeta } from "./meta.ts"
import { createModelIndex } from "../../model-index.ts"
import { readCompactions, readSessionRows, readToolCounts } from "./session-rows.ts"
import { treeUnits } from "./session-units.ts"
import { titleOf } from "../../../model/session-title.ts"

type Window = { from: number; to: number }

/**
 * The tree of one root session as a dataset: its units, its rows and its whole-tree tool and
 * compaction counts. With `window`, only the rows that started in it, and no tool counts.
 */
export function sessionDataset(
  db: Database,
  req: SessionRequest,
  rates: Map<string, Rate>,
  now: number,
  window?: Window,
): Dataset {
  const meta = readMeta(db)
  const byId = new Map(meta.map((s) => [s.id, s]))
  if (!byId.has(req.id)) throw new Error(`Unknown session ${req.id}`)
  const { ids, units } = treeUnits(meta, req.id)
  const unitOf = new Map(ids.map((id, i) => [id, i]))

  const { models, indexOf: addModel } = createModelIndex(req.models, rates)

  const rows: Row[] = []
  let inWindow = 0
  for (const r of readSessionRows(db, ids, window)) {
    if (!r.provider || !r.model) continue
    if (r.type === "compaction") inWindow++
    rows.push({
      s: 0,
      u: unitOf.get(r.session) as number,
      m: addModel(modelKey(r.provider, r.model)),
      t: r.time,
      e: Math.max(r.time, r.done ?? 0),
      input: r.input ?? 0,
      output: r.output ?? 0,
      reasoning: r.reasoning ?? 0,
      cacheRead: r.cacheRead ?? 0,
      cacheWrite: r.cacheWrite ?? 0,
      cost: r.cost ?? 0,
    })
  }

  // A day's detail never shows the whole-tree tool counts, so a window skips those two queries and
  // counts the compactions among its own rows.
  const info: SessionInfo = {
    id: req.id,
    title: titleOf((byId.get(req.id) as SessionMeta).title),
    tools: window ? {} : readToolCounts(db, ids),
    compactions: window ? inWindow : readCompactions(db, ids),
  }
  return { now, models, sessions: [info], units, rows }
}
