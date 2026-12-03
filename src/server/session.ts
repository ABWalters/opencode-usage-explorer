import type { Database } from "bun:sqlite"
import { summarize, summarizeDay } from "../model/summary.ts"
import type {
  Dataset,
  Rate,
  Row,
  SessionDay,
  SessionDayRequest,
  SessionInfo,
  SessionRequest,
  SessionSummary,
} from "../types.ts"
import { readMeta, type SessionMeta } from "./meta.ts"
import { createModelIndex } from "./model-index.ts"
import { readCompactions, readRawRows, readToolCounts } from "./session-rows.ts"
import { treeUnits } from "./session-units.ts"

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
  for (const r of readRawRows(db, ids, window)) {
    if (!r.provider || !r.model) continue
    if (r.type === "compaction") inWindow++
    rows.push({
      s: 0,
      u: unitOf.get(r.session) as number,
      m: addModel(`${r.provider}/${r.model}`),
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
    title: (byId.get(req.id) as SessionMeta).title || "Untitled session",
    tools: window ? {} : readToolCounts(db, ids),
    compactions: window ? inWindow : readCompactions(db, ids),
  }
  return { now, models, sessions: [info], units, rows }
}

/** One root session's summary: its detail within the list bounds and its days. */
export function readSession(
  db: Database,
  req: SessionRequest,
  rates: Map<string, Rate>,
  now: number,
): SessionSummary {
  return summarize(sessionDataset(db, req, rates, now))
}

/** The detail of the messages that started in [from, to) of a session: one day of it. */
export function readSessionDay(
  db: Database,
  req: SessionDayRequest,
  rates: Map<string, Rate>,
  now: number,
): SessionDay {
  const { from, to } = req
  return summarizeDay(sessionDataset(db, req, rates, now, { from, to }), from, to)
}
