import { MissingProviderError } from "../shared/missing-provider.ts"
import { UsageArgumentError } from "./period.ts"
import type { openForRead } from "./store-read.ts"

type Store = ReturnType<typeof openForRead>

/** Whether the store has a request on `provider/model` in the period. */
function hasRequestOnRoute(
  store: Store,
  route: string,
  period: { from: number; to: number },
): boolean {
  const [provider = "", ...model] = route.split("/")
  const row = store
    .query(
      `SELECT 1 AS found FROM requests WHERE provider = ? AND model = ?
        AND created >= ? AND created <= ? LIMIT 1`,
    )
    .get(provider, model.join("/"), period.from, period.to)
  return row !== null && row !== undefined
}

/** The `--price-as` source routes with no request in the period. */
export function unmatchedPriceAs(
  store: Store,
  priceAs: Array<string>,
  period: { from: number; to: number },
): Array<string> {
  return priceAs.flatMap((pair) => {
    const route = pair.split("=")[0] ?? ""
    return hasRequestOnRoute(store, route, period) ? [] : [route]
  })
}

/** A `--price-as` source that matches no request is a bad argument: exit 2, as `usage` reports it. */
export function assertPriceAsMatched(unmatched: Array<string>): void {
  if (unmatched.length > 0) {
    throw new UsageArgumentError(
      `--price-as ${unmatched.join(", ")} matches no request in the period; check the provider/model names.`,
    )
  }
}

/** The `--price-as` pairs as the JSON names them: the source route and the target model. */
export function priceAsJson(pairs: Array<string>): Array<{ from: string; to: string }> {
  return pairs.map((pair) => {
    const [from, to] = pair.split("=")
    return { from: from ?? "", to: to ?? "" }
  })
}

/** The note that says the estimate priced routes at list-price equivalents, not invoices. */
export function priceAsNote(pairs: Array<string>): string | undefined {
  if (pairs.length === 0) {
    return undefined
  }
  const anthropic = pairs.some((pair) => pair.split("=")[1]?.startsWith("anthropic/"))
  return `Note: ${pairs.join(", ")} priced as list-price equivalents (--price-as), not invoices.${
    anthropic
      ? " Anthropic cache writes use the 5-minute rate; OpenCode does not record the cache lifetime."
      : ""
  }`
}

/** A `--price-as` target that models.dev does not list is a bad argument: exit 2, not a failed read. */
export function missingProviderAsUsage(error: unknown): never {
  if (error instanceof MissingProviderError) {
    throw new UsageArgumentError(error.message)
  }
  throw error
}
