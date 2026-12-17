import { createAgentIndex, UNKNOWN_AGENT } from "../../../model/agent-key.ts"
import { modelKey } from "../../../model/model-key.ts"
import type { Database } from "bun:sqlite"
import type { Dataset, Row, SessionInfo } from "../../../model/dataset.ts"
import type { Rate } from "../../../wire/shared.ts"
import type { SessionRequest } from "../../../wire/session.ts"
import { readMeta } from "./meta.ts"
import type { SessionMeta } from "./meta.ts"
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
  if (!byId.has(req.id)) {
    throw new Error(`Unknown session ${req.id}`)
  }
  const { ids, units } = treeUnits(meta, req.id)
  const unitOf = new Map(ids.map((id, i) => [id, i]))

  const { models, indexOf: addModel } = createModelIndex(req.models, rates)

  const { names: agentNames, indexOf: addAgent } = createAgentIndex()
  const rows: Array<Row> = []
  for (const r of readSessionRows(db, ids, window)) {
    if (!r.provider || !r.model) {
      continue
    }
    rows.push({
      s: 0,
      u: unitOf.get(r.session) as number,
      m: addModel(modelKey(r.provider, r.model)),
      a: addAgent(r.agent || UNKNOWN_AGENT),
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

  // A day's detail never shows the whole-tree tool counts, so a window skips that query and counts
  // only its own compactions.
  const info: SessionInfo = {
    id: req.id,
    title: titleOf((byId.get(req.id) as SessionMeta).title),
    tools: window ? {} : readToolCounts(db, ids),
    compactions: readCompactions(db, ids, window),
  }
  return { now, models, sessions: [info], units, agentNames, rows }
}
