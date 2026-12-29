import type { Config } from "../server/options.ts"
import { createUsage } from "../server/usage.ts"
import type { ApiPricingModelResult, ApiPricingRequest } from "../wire/api-pricing.ts"
import type { UsageGroupBy } from "./usage-args.ts"
import { missingProviderAsUsage } from "./price-as.ts"
import { PARTIAL, formatRecordedUsd } from "./usd.ts"

/**
 * One API-price estimate. `usd` is undefined when no request in it could be priced. `priced`,
 * `unpriced` and `unknownRoute` count the requests that were priced, could not be priced, and
 * were on a route the estimate cannot price.
 */
export type ApiEstimate = {
  usd: number | undefined
  priced: number
  unpriced: number
  unknownRoute: number
  /** The figures of each model the request named, when it named any (see `ApiPricingRequest`). */
  models?: Array<ApiPricingModelResult>
}

/** The JSON form of a coverage: the three request counts, named the same everywhere. */
type ApiCoverage = { priced: number; unpriced: number; unknownRoute: number }

type Estimator = (request: ApiPricingRequest) => Promise<ApiEstimate>

/**
 * The seam for tests: a rate catalogue to use in place of the one that fetches prices. Commands
 * take it as an optional dependency, and the CLI passes none.
 */
export type EstimateDeps = { rateCatalog?: Parameters<typeof createUsage>[0]["rateCatalog"] }

/** The groupings that have an API-price estimate for each group (see `groupRequest`). */
export const ESTIMATED_GROUPINGS: ReadonlySet<UsageGroupBy> = new Set<UsageGroupBy>([
  "model",
  "agent",
  "tree",
])

/**
 * Runs `run` with one estimator, which reads OpenCode's database live and prices each request on
 * the credential route. The estimates always price, whatever the store's own configuration says,
 * because the caller asked for them. The reader is opened once for all of them and closed after.
 */
export async function withEstimator<T>(
  config: Config,
  deps: EstimateDeps,
  run: (estimate: Estimator) => Promise<T>,
): Promise<T> {
  const usage = createUsage({
    ...config,
    fillApiPricing: true,
    listModels: async () => [],
    ...(deps.rateCatalog === undefined ? {} : { rateCatalog: deps.rateCatalog }),
  })
  const estimate: Estimator = async (request) => {
    const result = await usage.apiPricing(request)
    return {
      usd: result.priced > 0 ? result.cost : undefined,
      priced: result.priced,
      unpriced: result.unpriced,
      unknownRoute: result.unknownRoute,
      ...(result.models === undefined ? {} : { models: result.models }),
    }
  }
  try {
    return await run(estimate).catch(missingProviderAsUsage)
  } finally {
    usage.close()
  }
}

/** The coverage of an estimate, in the JSON's names. */
export const coverageOf = (estimate: ApiEstimate): ApiCoverage => ({
  priced: estimate.priced,
  unpriced: estimate.unpriced,
  unknownRoute: estimate.unknownRoute,
})

/**
 * An estimate as text: a dash when no request could be priced, and `(partial)` when some requests
 * could not be priced, so the figure is a lower bound.
 */
export function estimateText(estimate: ApiEstimate | undefined): string {
  if (estimate === undefined || estimate.usd === undefined) {
    return "–"
  }
  const partial = estimate.unpriced + estimate.unknownRoute > 0
  return partial ? `${formatRecordedUsd(estimate.usd)} ${PARTIAL}` : formatRecordedUsd(estimate.usd)
}

/** The request for one group of `usage --by`: a tree over its session tree, an agent or a model over the range. */
export function groupRequest(
  groupBy: UsageGroupBy,
  key: string,
  window: { from: number; to: number },
): ApiPricingRequest | undefined {
  switch (groupBy) {
    case "tree":
      return { scope: "session", rootId: key, window }
    case "agent":
      return { scope: "range", window, focus: { kind: "agent", agent: key } }
    case "model":
      return { scope: "range", window, focus: { kind: "model", model: key } }
    default:
      return undefined
  }
}
