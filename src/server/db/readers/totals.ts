import type { Database } from "bun:sqlite"
import { QUARTER } from "../../../shared/time.ts"
import { rangeParams, USAGE } from "../usage-sql.ts"
import type { Range } from "../usage-sql.ts"

/** Usage of one model in one quarter hour (`q` counts quarters from the epoch). `model` is "provider/id". */
export type QuarterRow = {
  q: number
  model: string
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
}

/** The usage in `range`, summed over sessions: one row per quarter hour and model. */
export function readQuarterModels(db: Database, range: Range): Array<QuarterRow> {
  return db
    .query(
      `${USAGE} SELECT t / ${QUARTER} AS q, p || '/' || id AS model,
        sum(input) AS input, sum(output) AS output, sum(reasoning) AS reasoning,
        sum(cacheRead) AS cacheRead, sum(cacheWrite) AS cacheWrite, sum(cost) AS cost
      FROM m WHERE p IS NOT NULL AND id IS NOT NULL GROUP BY 1, 2`,
    )
    .all(...rangeParams(range)) as Array<QuarterRow>
}
