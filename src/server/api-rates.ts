import { catalogIdOf } from "../model/api-pricing.ts"
import type { PricingObject } from "../model/api-pricing.ts"
import type { createRateCatalog } from "./rate-catalog.ts"

type RateSource = Pick<ReturnType<typeof createRateCatalog>, "get">

/** The list rates of the models one read prices, merged from each provider that was asked. */
type ApiRates = {
  available: boolean
  stale: boolean
  fetchedAt?: number
  models: Record<string, PricingObject | null>
}

/**
 * The list rates of `ids`, each read from its own provider's catalog. An id with no provider in
 * `providerOf` is an OpenAI model, the provider the estimate has always read. A provider is asked
 * only when one of the ids belongs to it, so an unused provider is never downloaded. The rates are
 * unavailable when any provider asked cannot supply them.
 */
export async function readApiRates(
  catalogFor: (provider: string) => RateSource,
  ids: Array<string>,
  providerOf: ReadonlyMap<string, string>,
): Promise<ApiRates> {
  const byProvider = new Map<string, Set<string>>()
  for (const id of ids) {
    const provider = providerOf.get(id) ?? "openai"
    const bucket = byProvider.get(provider) ?? new Set<string>()
    bucket.add(catalogIdOf(id))
    byProvider.set(provider, bucket)
  }
  const snapshots = await Promise.all(
    [...byProvider].map(([provider, bucket]) => catalogFor(provider).get([...bucket])),
  )
  // No prototype, so an ID such as "constructor" is an ordinary key with no rate.
  const models: Record<string, PricingObject | null> = {}
  Object.setPrototypeOf(models, null)
  for (const snapshot of snapshots) {
    Object.assign(models, snapshot.models)
  }
  const fetched = snapshots.flatMap((snapshot) =>
    snapshot.fetchedAt === undefined ? [] : [snapshot.fetchedAt],
  )
  return {
    available: snapshots.every((snapshot) => snapshot.available),
    stale: snapshots.some((snapshot) => snapshot.stale),
    ...(fetched.length === 0 ? {} : { fetchedAt: Math.min(...fetched) }),
    models,
  }
}
