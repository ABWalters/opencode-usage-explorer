import type { Database } from "bun:sqlite"
import type { Dataset } from "../../model/dataset.ts"
import type { Rate } from "../../wire/shared.ts"
import type { CallsRequest, ToolCallsRequest } from "../../wire/tools.ts"
import type { SessionRequest } from "../../wire/session.ts"
import { readMeta } from "./readers/meta.ts"
import { sessionDataset } from "./readers/session.ts"
import { readSessionUsage } from "./readers/sessions.ts"
import { createToolCalls } from "./readers/tool-calls.ts"
import { readSessionTotals, readTotals } from "./readers/totals.ts"
import type { TotalsRead } from "./readers/totals.ts"
import type { Reader } from "./serve.ts"
import type { Range } from "./usage-sql.ts"
import { sessionTree } from "./readers/tree.ts"
import { priceAsMap, readApiPricing } from "./api-pricing-read.ts"
import type { ApiPricingModel, ApiPricingScope } from "./api-pricing-read.ts"
import type { ApiPricingRequest } from "../../wire/api-pricing.ts"

/** What `session` takes: the request, the model rates as entries, the clock and an optional window. */
export type SessionInput = {
  req: SessionRequest
  rates: Array<[string, Rate]>
  now: number
  window?: { from: number; to: number }
}

/** A session's detail and its slices, read together so both come from one database snapshot. */
export type SessionDetailRead = { dataset: Dataset; slices: TotalsRead }
export type SessionDayRead = { dataset: Dataset }

/**
 * The detail of one root session and the usage of its whole tree, inside one read transaction.
 * Each statement otherwise takes its own snapshot, so rows written between two of them would show
 * in one part of the answer and not the other.
 */
export function readSessionDetail(db: Database, i: SessionInput): SessionDetailRead {
  db.run("BEGIN")
  try {
    return {
      dataset: sessionDataset(db, i.req, new Map(i.rates), i.now),
      slices: readSessionTotals(db, sessionTree(readMeta(db), i.req.id)),
    }
  } finally {
    db.run("COMMIT")
  }
}

function readSessionDay(db: Database, i: SessionInput): SessionDayRead {
  db.run("BEGIN")
  try {
    const dataset = sessionDataset(db, i.req, new Map(i.rates), i.now, i.window)
    return { dataset }
  } finally {
    db.run("COMMIT")
  }
}

const tools = createToolCalls()

/**
 * The reads the Worker answers by name. Each takes a plain input and returns plain data; the main
 * thread applies the pure model code to what comes back.
 */
export const readers: Record<string, Reader> = {
  meta: (db) => readMeta(db),
  totals: (db, range: Range) => readTotals(db, range),
  sessions: (db, range: Range) => readSessionUsage(db, range),
  session: (db, i: SessionInput) => readSessionDay(db, i),
  apiPricing: (
    db,
    input: {
      request: ApiPricingRequest
      models: Array<ApiPricingModel>
    },
  ) => {
    const { request, models } = input
    const excludeTemp = request.excludeTemp === true
    const scope: ApiPricingScope =
      request.scope === "range"
        ? { range: request.window, focus: request.focus, excludeTemp }
        : {
            sessionIds: sessionTree(readMeta(db), request.rootId),
            ...(request.window ? { window: request.window } : {}),
            focus: request.focus,
            excludeTemp,
          }
    return readApiPricing(db, models, scope, priceAsMap(request.priceAs))
  },
  sessionDetail: (db, i: SessionInput) => readSessionDetail(db, i),
  toolCalls: (db, req: ToolCallsRequest) => tools.breakdown(db, req),
  toolCallList: (db, req: CallsRequest) => tools.list(db, req),
}
