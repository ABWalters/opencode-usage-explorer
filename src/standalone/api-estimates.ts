import type { Config } from "../server/options.ts"
import { createUsage } from "../server/usage.ts"
import type { ApiPricingRequest } from "../wire/api-pricing.ts"
import type { UsageGroupBy } from "./usage-args.ts"

/**
 * One API-price estimate. `usd` is undefined when no request in it could be priced, so the
 * caller shows a dash rather than $0.00.
 */
export type ApiEstimate = {
  usd: number | undefined
  priced: number
  unpriced: number
  unknownRoute: number
}

type Estimator = (request: ApiPricingRequest) => Promise<ApiEstimate>

/**
 * Runs `run` with one estimator, which reads OpenCode's database live and prices each request on
 * the credential route. The reader is opened once for all the estimates and closed after them.
 */
export async function withEstimator<T>(
  config: Config,
  run: (estimate: Estimator) => Promise<T>,
): Promise<T> {
  const usage = createUsage({ ...config, listModels: async () => [] })
  try {
    return await run(async (request) => {
      const result = await usage.apiPricing(request)
      return {
        usd: result.priced > 0 ? result.cost : undefined,
        priced: result.priced,
        unpriced: result.unpriced,
        unknownRoute: result.unknownRoute,
      }
    })
  } finally {
    usage.close()
  }
}

/**
 * The estimate request for one group of `usage --by`: a tree is priced over its whole session
 * tree, an agent or a model over the range with that focus. Other groupings have no estimate.
 */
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
