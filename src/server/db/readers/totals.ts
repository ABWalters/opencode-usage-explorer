import type { Database } from "bun:sqlite"
import { QUARTER } from "../../../shared/time.ts"
import { rangeParams, usageCte, USAGE } from "../usage-sql.ts"
import type { Range } from "../usage-sql.ts"

/**
 * Usage of one model by one agent in one quarter hour (`q` counts quarters from the epoch).
 * `model` is "provider/id"; `agent` is empty when the message names none.
 */
type QuarterRow = {
  q: number
  model: string
  agent: string
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
}

/** One session an agent sent messages in; each pair appears once. */
type AgentSession = { agent: string; session: string }

export type TotalsRead = { groups: Array<QuarterRow>; sessions: Array<AgentSession> }

type Row = QuarterRow & { kind: number; session: string }

/**
 * The usage in `range`, summed over sessions: one row per quarter hour, model and agent, and one
 * row per agent with its session count.
 */
export function readTotals(db: Database, range: Range): TotalsRead {
  return readUsage(db, USAGE, rangeParams(range))
}

/**
 * The usage of one session tree (the root and its subagents, `ids`) over its whole life: the same
 * rows as `readTotals`, without a time range.
 */
export function readSessionTotals(db: Database, ids: Array<string>): TotalsRead {
  const marks = ids.map(() => "?").join(",")
  return readUsage(db, usageCte(`m.session_id IN (${marks})`), ids)
}

/**
 * One statement, so the messages are scanned once: the materialized `m` feeds both selects.
 * `cte` defines `m` and takes `params`.
 */
function readUsage(db: Database, cte: string, params: Array<string | number>): TotalsRead {
  const rows = db
    .query(
      `${cte} SELECT 0 AS kind, t / ${QUARTER} AS q, p || '/' || id AS model, agent,
        sum(input) AS input, sum(output) AS output, sum(reasoning) AS reasoning,
        sum(cacheRead) AS cacheRead, sum(cacheWrite) AS cacheWrite, sum(cost) AS cost,
        '' AS session
      FROM m WHERE p IS NOT NULL AND id IS NOT NULL GROUP BY 2, 3, 4
      UNION ALL
      SELECT DISTINCT 1, 0, '', agent, 0, 0, 0, 0, 0, 0, s
      FROM m WHERE p IS NOT NULL AND id IS NOT NULL`,
    )
    .all(...params) as Array<Row>
  const groups: Array<QuarterRow> = []
  const sessions: Array<AgentSession> = []
  for (const { kind, session, ...g } of rows) {
    if (kind === 0) {
      groups.push(g)
    } else {
      sessions.push({ agent: g.agent, session })
    }
  }
  return { groups, sessions }
}
