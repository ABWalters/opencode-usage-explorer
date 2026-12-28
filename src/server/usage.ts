import { existsSync } from "node:fs"
import { hostname as osHostname } from "node:os"
import { CONTRACT_VERSION } from "../wire/info.ts"
import { summarize, summarizeDay } from "../model/summary.ts"
import type { CallsPage, CallsRequest, ToolBreakdown, ToolCallsRequest } from "../wire/tools.ts"
import type { Info } from "../wire/info.ts"
import type { SessionDayRequest, SessionRequest } from "../wire/session.ts"
import type { SessionsRequest } from "../wire/sessions.ts"
import type { TotalsRequest } from "../wire/totals.ts"
import { createDbClient } from "./db/client.ts"
import { DbError, missingDatabase, withVersions } from "./db/errors.ts"
import { resolvedPath } from "./db/open.ts"
import type { SessionUsage } from "./db/readers/sessions.ts"
import type { TotalsRead } from "./db/readers/totals.ts"
import type { SessionDayRead, SessionDetailRead, SessionInput } from "./db/readers.ts"
import { windowProblem } from "../shared/time.ts"
import { parseRates } from "./rates.ts"
import { rankSessions } from "./sessions.ts"
import { foldTotals } from "./totals.ts"
import { priceBasisOf } from "../model/api-pricing.ts"
import { createRateCatalog } from "./rate-catalog.ts"
import { readApiRates } from "./api-rates.ts"
import type { ApiPricingModel } from "./db/api-pricing-read.ts"
import { qualified } from "./db/api-pricing-read.ts"
import { MissingProviderError } from "../shared/missing-provider.ts"
import type { ApiPricingRequest, ApiPricingResult } from "../wire/api-pricing.ts"
import { reportTotals, standaloneTotals } from "./report.ts"
import type { ReportGroupBy } from "./report.ts"
import type { StandaloneTotalsRequest } from "../standalone/contract.ts"
import { pricingModelPartitions } from "../model/model-cost.ts"

/** The one error for a range over the limit; the wire schema checks the same rule. */
function assertWindow(from: number, to: number) {
  const problem = windowProblem(from, to)
  if (problem) {
    throw new DbError("window-too-large", problem)
  }
}

type UsageOptions = {
  /** The database file to read. */
  path: string
  fillApiPricing?: boolean
  rateCatalog?: Pick<ReturnType<typeof createRateCatalog>, "get">
  /** Model list from OpenCode; a failure means no rates, so fallback prices apply. */
  listModels: () => Promise<unknown>
  /** Set when the options were invalid: every data read fails with it; `info` still answers. */
  configError?: Error
  /** The running OpenCode version, named in the unsupported-schema message. */
  openCodeVersion?: string
  now?: () => number
  hostname?: () => string
}

/**
 * Every data read runs in the database Worker (`db/`), which opens the file read-only and checks
 * its schema; this side sends a plain input and applies the pure model code to the plain answer.
 */
export function createUsage(opts: UsageOptions) {
  const now = opts.now ?? Date.now
  const hostname = opts.hostname ?? osHostname
  const { path } = opts
  const client = createDbClient({ path: () => path })
  // One catalog per provider, kept for the life of the server so each shard is read once a day.
  const catalogs = new Map<string, ReturnType<typeof createRateCatalog>>()
  const catalogFor = (provider: string) => {
    if (opts.rateCatalog) {
      return opts.rateCatalog
    }
    const known = catalogs.get(provider) ?? createRateCatalog({ provider })
    catalogs.set(provider, known)
    return known
  }
  const read = <T>(name: string, input?: unknown): Promise<T> => {
    if (opts.configError) {
      return Promise.reject(opts.configError)
    }
    // Checked here, not in the Worker, so a missing file never reaches SQLite's own error.
    if (!existsSync(path)) {
      return Promise.reject(missingDatabase(path))
    }
    return client.call<T>(name, input).catch((error: unknown) => {
      throw withVersions(error, opts.openCodeVersion)
    })
  }
  const rates = async () => [...parseRates(await opts.listModels().catch(() => []))]
  const apiPricing = async (request: ApiPricingRequest): Promise<ApiPricingResult> => {
    const modelKeys = request.models ? new Set(request.models) : undefined
    if (!opts.fillApiPricing) {
      return {
        cost: 0,
        priced: 0,
        unpriced: 0,
        unknownRoute: 0,
        eligible: 0,
        stale: false,
        ...(request.models || request.other ? { models: [] } : {}),
      }
    }
    const classification = await read<
      Array<{
        provider: string
        model: string
        priceModel?: string
        amount: number
        priced: number
        unpriced: number
        unknownRoute: number
      }>
    >("apiPricing", {
      request,
      models: [],
    })
    // A `--price-as` route is discovered under its target model, the one whose rates price it.
    const discovered = [
      ...new Set(
        classification
          .filter((group) => group.unpriced > 0)
          .map((group) => group.priceModel ?? qualified(group.provider, group.model)),
      ),
    ]
    if (discovered.length === 0) {
      return {
        cost: 0,
        priced: 0,
        unpriced: 0,
        unknownRoute: classification.reduce((sum, group) => sum + group.unknownRoute, 0),
        eligible: 0,
        stale: false,
        ...(request.models || request.other
          ? {
              models: pricingModelPartitions(classification, modelKeys, request.other === true),
            }
          : {}),
      }
    }
    const snapshot = await readApiRates(catalogFor, discovered)
    // Only a `--price-as` target must have a catalog. Any other provider without one is unpriced.
    const targets = new Set((request.priceAs ?? []).map((pair) => pair.split("=")[1] ?? ""))
    const missingTargets = snapshot.missing.filter((provider) =>
      [...targets].some((target) => target.split("/")[0] === provider),
    )
    if (missingTargets.length > 0) {
      throw new MissingProviderError(missingTargets)
    }
    // A provider that could not be read leaves only its own routes unpriced; the rest still price.
    const models: Array<ApiPricingModel> = discovered.map((id) => ({
      id,
      ...priceBasisOf(id, snapshot.models[id]),
    }))
    const groups = await read<typeof classification>("apiPricing", { request, models })
    const priced = groups.reduce((sum, group) => sum + group.priced, 0)
    return {
      cost: groups.reduce((sum, group) => sum + group.amount, 0),
      priced,
      unpriced: groups.reduce((sum, group) => sum + group.unpriced, 0),
      unknownRoute: groups.reduce((sum, group) => sum + group.unknownRoute, 0),
      eligible: groups.reduce((sum, group) => sum + group.priced + group.unpriced, 0),
      stale: snapshot.stale,
      // Set only when no route could be priced because its provider could not be read.
      ...(snapshot.unavailable.length > 0 && priced === 0 ? { unavailable: true } : {}),
      ...(snapshot.fetchedAt === undefined ? {} : { fetchedAt: snapshot.fetchedAt }),
      ...(request.models || request.other
        ? { models: pricingModelPartitions(groups, modelKeys, request.other === true) }
        : {}),
    }
  }
  const sessionInput = async (
    req: SessionRequest,
    window?: SessionInput["window"],
  ): Promise<SessionInput> => ({ req, rates: await rates(), now: now(), window })
  return {
    close: () => client.close(),
    info: async (): Promise<Info> => {
      const host = hostname()
      return {
        host,
        dbKey: `${host}:${resolvedPath(path)}`,
        contractVersion: CONTRACT_VERSION,
        fillApiPricing: opts.fillApiPricing ?? false,
      }
    },
    totals: async ({ tz, from, to, bar }: TotalsRequest) => {
      assertWindow(from, to)
      return foldTotals(await read<TotalsRead>("totals", { from, to }), tz, bar)
    },
    report: async (input: { from: number; to: number; groupBy: ReportGroupBy }) => {
      assertWindow(input.from, input.to)
      return reportTotals(
        await read<TotalsRead>("totals", { from: input.from, to: input.to }),
        input.groupBy,
      )
    },
    standaloneTotals: async (input: StandaloneTotalsRequest) => {
      assertWindow(input.from, input.to)
      return standaloneTotals(
        await read<TotalsRead>("totals", { from: input.from, to: input.to }),
        input,
      )
    },
    sessions: async (input: SessionsRequest) => {
      const { from, to } = input
      assertWindow(from, to)
      return rankSessions(await read<SessionUsage>("sessions", { from, to }), input)
    },
    session: async (input: SessionRequest) => {
      // One Worker read for both, so the detail and the slices come from the same snapshot.
      const session = await sessionInput(input)
      const detail = await read<SessionDetailRead>("sessionDetail", {
        ...session,
      })
      return {
        ...summarize(detail.dataset, input.tz),
        slices: foldTotals(detail.slices, input.tz, "day"),
      }
    },
    sessionDay: async (input: SessionDayRequest) => {
      const { from, to } = input
      const session = await sessionInput(input, { from, to })
      const result = await read<SessionDayRead>("session", {
        ...session,
      })
      return {
        ...summarizeDay(result.dataset, from, to),
      }
    },
    toolCalls: (input: ToolCallsRequest) => read<ToolBreakdown>("toolCalls", input),
    apiPricing,
    toolCallList: (input: CallsRequest) => read<CallsPage>("toolCallList", input),
  }
}
