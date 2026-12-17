import { sessionDetail } from "../src/model/session-detail.ts"
import type { Dataset, Row } from "../src/model/dataset.ts"

// Tuesday 10 Nov 2026, 15:30 local time.
export const NOW = new Date(2026, 10, 10, 15, 30).getTime()
export const at = (month: number, day: number, hour = 12) =>
  new Date(2026, month, day, hour).getTime()

export const row = (over: Partial<Row>): Row => ({
  s: 0,
  u: 0,
  m: 0,
  a: 0,
  t: NOW,
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  cost: 0,
  ...over,
  e: over.e ?? over.t ?? NOW,
})

/** The detail of a session that the test expects to exist. */
export function detail(ds: Dataset, session: number) {
  const d = sessionDetail(ds, session)
  if (!d) {
    throw new Error(`no detail for session ${session}`)
  }
  return d
}
