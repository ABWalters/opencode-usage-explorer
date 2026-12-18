import { summarize, summarizeDay } from "../../src/model/summary.ts"
import type { Dataset, Row, SessionInfo } from "../../src/model/dataset.ts"
import type { TotalsRead } from "../../src/server/db/readers/totals.ts"
import { foldTotals } from "../../src/server/totals.ts"
import { QUARTER } from "../../src/shared/time.ts"
import type { ModelInfo } from "../../src/wire/shared.ts"
import type {
  SessionDay,
  SessionDayRequest,
  SessionRequest,
  SessionSummary,
} from "../../src/wire/session.ts"
import { createAgentIndex, UNKNOWN_AGENT } from "../../src/model/agent-key.ts"
import { CATALOG } from "../fixtures/model.ts"
import type { Fixture, StoredRow, StoredSession } from "../fixtures/model.ts"
import { modelInfo } from "./model.ts"
import { titleOf } from "../../src/model/session-title.ts"

/** The Session call: one root session's summary and its day slices, as the server builds them. */
export function sessionOf(fx: Fixture, req: SessionRequest): SessionSummary {
  const ds = datasetOf(fx, req)
  return { ...summarize(ds, req.tz), slices: foldTotals(groupsOf(ds), req.tz, "day") }
}

/** The dataset's messages as the server's grouped slice read gives them, for the same fold. */
function groupsOf(ds: Dataset): TotalsRead {
  const groups = ds.rows.map((r) => ({
    q: Math.floor(r.t / QUARTER),
    model: ds.models[r.m]?.key ?? "",
    agent: ds.agentNames[r.a] ?? "",
    input: r.input,
    output: r.output,
    reasoning: r.reasoning,
    cacheRead: r.cacheRead,
    cacheWrite: r.cacheWrite,
    cost: r.cost,
  }))
  const sessions = new Map<string, { agent: string; session: string }>()
  for (const r of ds.rows) {
    const agent = ds.agentNames[r.a] ?? ""
    const session = ds.units[r.u]?.id ?? ""
    sessions.set(`${agent}|${session}`, { agent, session })
  }
  return { groups, sessions: [...sessions.values()] }
}

/** The SessionDay call: the same rows restricted to [from, to), summarised as the server does. */
export function sessionDayOf(fx: Fixture, req: SessionDayRequest): SessionDay {
  return summarizeDay(datasetOf(fx, req), req.from, req.to)
}

/** One root session's tree as the server reads it: rows and units, models in the request's order. */
function datasetOf(fx: Fixture, req: SessionRequest): Dataset {
  const s: StoredSession | undefined = fx.sessions.find((x) => x.id === req.id)
  if (!s) {
    throw new Error(`Unknown session ${req.id}`)
  }
  const models: Array<ModelInfo> = []
  const index = new Map<string, number>()
  const add = (key: string) => {
    if (index.has(key)) {
      return index.get(key) as number
    }
    index.set(key, models.length)
    models.push(modelInfo(key))
    return models.length - 1
  }
  for (const key of req.models) {
    add(key)
  }
  const { names: agentNames, indexOf: addAgent } = createAgentIndex()
  const rows: Array<Row> = [...s.rows]
    .sort((a, b) => a.t - b.t)
    .map((r: StoredRow) => ({
      s: 0,
      u: r.u,
      m: add(CATALOG[r.k]?.key ?? ""),
      a: addAgent(s.units[r.u]?.agent || UNKNOWN_AGENT),
      t: r.t,
      e: r.e,
      input: r.input,
      output: r.output,
      reasoning: r.reasoning,
      cacheRead: r.cacheRead,
      cacheWrite: r.cacheWrite,
      cost: r.cost,
    }))
  const info: SessionInfo = {
    id: s.id,
    title: titleOf(s.units[0]?.title),
    tools: s.tools,
    compactions: s.compactions,
  }
  return {
    now: fx.now,
    models,
    sessions: [info],
    units: s.units.map((u) => ({ ...u, s: 0 })),
    agentNames,
    rows,
  }
}
