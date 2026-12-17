import { modelKey } from "../model/model-key.ts"
import type { Rate } from "../wire/shared.ts"
import { isRecord } from "../shared/record.ts"

/** The value when it is a number, else `fallback`: a missing or non-numeric price counts as zero. */
const numberOr = (value: unknown, fallback: number) =>
  typeof value === "number" ? value : fallback

/** The rows of a model list: a bare array, or an object with the array under `data`. */
function itemsOf(list: unknown): Array<unknown> {
  if (Array.isArray(list)) {
    return list
  }
  if (isRecord(list) && Array.isArray(list.data)) {
    return list.data
  }
  return []
}

/** Model rates from OpenCode's model API: the base price tier, keyed by "provider/model". */
export function parseRates(list: unknown): Map<string, Rate> {
  const rates = new Map<string, Rate>()
  for (const item of itemsOf(list)) {
    if (!isRecord(item)) {
      continue
    }
    const tiers = Array.isArray(item.cost)
      ? item.cost.map((t) => (isRecord(t) ? t : undefined))
      : []
    const c = tiers.find((t) => !t?.tier) ?? tiers[0]
    if (!c || typeof c.input !== "number") {
      continue
    }
    const cache = isRecord(c.cache) ? c.cache : {}
    const rate: Rate = [
      c.input,
      numberOr(c.output, 0),
      numberOr(cache.read, 0),
      numberOr(cache.write, 0),
    ]
    for (const id of new Set([item.id, item.modelID].filter(Boolean))) {
      rates.set(modelKey(String(item.providerID), String(id)), rate)
    }
  }
  return rates
}
