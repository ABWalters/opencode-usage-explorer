import type { Database } from "bun:sqlite"
import { type Range, usageSlices } from "../usage-days.ts"

/** Usage of one model in one quarter hour. `model` is "provider/id". */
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
export async function readQuarterModels(db: Database, range: Range): Promise<QuarterRow[]> {
  const sums = new Map<string, QuarterRow>()
  for (const s of await usageSlices(db, range)) {
    const key = `${s.q}|${s.model}`
    const row = sums.get(key) ?? {
      q: s.q,
      model: s.model,
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
    }
    row.input += s.input
    row.output += s.output
    row.reasoning += s.reasoning
    row.cacheRead += s.cacheRead
    row.cacheWrite += s.cacheWrite
    row.cost += s.cost
    sums.set(key, row)
  }
  return [...sums.values()]
}
