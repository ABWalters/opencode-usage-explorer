import { catalogIdOf } from "../model/api-pricing.ts"
import type { PricingObject } from "../model/api-pricing.ts"
import type { createRateCatalog } from "./rate-catalog.ts"

type RateSource = Pick<ReturnType<typeof createRateCatalog>, "get">

/** The list rates of the models one read prices, keyed by provider-qualified ID. */
type ApiRates = {
  /**
   * The rate of each asked ID. An ID whose provider could not be read has no entry, so its
   * requests are unpriced; the other providers still price theirs.
   */
  models: Record<string, PricingObject | null>
  /** Providers models.dev has no catalog for. The estimate cannot price a route that names one. */
  missing: Array<string>
  /** Providers whose catalog could not be read now. */
  unavailable: Array<string>
  stale: boolean
  fetchedAt?: number
}

/** Splits `provider/model` at its first `/`: provider IDs never contain one. */
function split(id: string): { provider: string; model: string } {
  const at = id.indexOf("/")
  return { provider: id.slice(0, at), model: id.slice(at + 1) }
}

/**
 * The list rates of `ids` (`provider/model`), each read from its own provider's catalog. A provider
 * is asked only when one of the ids belongs to it, so an unused provider is never downloaded. A
 * `-fast` ID reads its base model's rates; the Fast factor is applied by the caller.
 */
export async function readApiRates(
  catalogFor: (provider: string) => RateSource,
  ids: Array<string>,
): Promise<ApiRates> {
  const byProvider = new Map<string, Map<string, Array<string>>>()
  for (const id of ids) {
    const { provider, model } = split(id)
    const bucket = byProvider.get(provider) ?? new Map<string, Array<string>>()
    const base = catalogIdOf(model)
    bucket.set(base, [...(bucket.get(base) ?? []), id])
    byProvider.set(provider, bucket)
  }
  const reads = await Promise.all(
    [...byProvider].map(async ([provider, bucket]) => ({
      provider,
      bucket,
      snapshot: await catalogFor(provider).get([...bucket.keys()]),
    })),
  )
  // No prototype, so an ID such as "constructor" is an ordinary key with no rate.
  const models: Record<string, PricingObject | null> = {}
  Object.setPrototypeOf(models, null)
  const missing: Array<string> = []
  const unavailable: Array<string> = []
  for (const { provider, bucket, snapshot } of reads) {
    if (snapshot.missing) {
      missing.push(provider)
    } else if (!snapshot.available) {
      unavailable.push(provider)
    }
    for (const [base, qualifiedIds] of bucket) {
      if (!snapshot.available || !Object.hasOwn(snapshot.models, base)) {
        continue
      }
      for (const id of qualifiedIds) {
        models[id] = snapshot.models[base] ?? null
      }
    }
  }
  const fetched = reads.flatMap(({ snapshot }) =>
    snapshot.fetchedAt === undefined ? [] : [snapshot.fetchedAt],
  )
  return {
    models,
    missing,
    unavailable,
    stale: reads.some(({ snapshot }) => snapshot.stale),
    ...(fetched.length === 0 ? {} : { fetchedAt: Math.min(...fetched) }),
  }
}
