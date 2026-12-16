import type { Rate } from "../../wire/shared.ts"
import type { CallsRequest, ToolCallsRequest } from "../../wire/tools.ts"
import type { SessionRequest } from "../../wire/session.ts"
import { readMeta } from "./readers/meta.ts"
import { sessionDataset } from "./readers/session.ts"
import { readSessionUsage } from "./readers/sessions.ts"
import { createToolCalls } from "./readers/tool-calls.ts"
import { readQuarterModels } from "./readers/totals.ts"
import type { Reader } from "./serve.ts"
import type { Range } from "./usage-sql.ts"

/** What `session` takes: the request, the model rates as entries, the clock and an optional window. */
export type SessionInput = {
  req: SessionRequest
  rates: Array<[string, Rate]>
  now: number
  window?: { from: number; to: number }
}

const tools = createToolCalls()

/**
 * The reads the Worker answers by name. Each takes a plain input and returns plain data; the main
 * thread applies the pure model code to what comes back.
 */
export const readers: Record<string, Reader> = {
  meta: (db) => readMeta(db),
  totals: (db, range: Range) => readQuarterModels(db, range),
  sessions: (db, range: Range) => readSessionUsage(db, range),
  session: (db, i: SessionInput) => sessionDataset(db, i.req, new Map(i.rates), i.now, i.window),
  toolCalls: (db, req: ToolCallsRequest) => tools.breakdown(db, req),
  toolCallList: (db, req: CallsRequest) => tools.list(db, req),
}
