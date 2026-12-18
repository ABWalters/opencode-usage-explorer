import type { Database } from "bun:sqlite"
import { summarize, summarizeDay } from "../src/model/summary.ts"
import { sessionDataset } from "../src/server/db/readers/session.ts"
import type { Rate } from "../src/wire/shared.ts"
import type { SessionDayRequest, SessionRequest } from "../src/wire/session.ts"

/** A root session's summary, read the way the RPC does it: the dataset, then the pure summary. */
export const readSession = (
  db: Database,
  req: SessionRequest,
  rates: Map<string, Rate>,
  now: number,
) => summarize(sessionDataset(db, req, rates, now), req.tz)

/** One day of a session's detail. */
export function readSessionDay(
  db: Database,
  req: SessionDayRequest,
  rates: Map<string, Rate>,
  now: number,
) {
  const { from, to } = req
  return summarizeDay(sessionDataset(db, req, rates, now, { from, to }), from, to)
}
