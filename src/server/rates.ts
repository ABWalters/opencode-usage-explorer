import { modelKey } from "../model/model-key.ts"
import type { Rate } from "../wire/shared.ts"

type PriceTier = {
  tier?: string
  input?: number
  output?: number
  cache?: { read?: number; write?: number }
}
type ModelItem = { id?: string; modelID?: string; providerID?: string; cost?: Array<PriceTier> }

/** Model rates from OpenCode's model API: the base price tier, keyed by "provider/model". */
export function parseRates(list: unknown): Map<string, Rate> {
  const items = Array.isArray(list)
    ? list
    : Array.isArray((list as { data?: unknown })?.data)
      ? (list as { data: Array<unknown> }).data
      : []
  const rates = new Map<string, Rate>()
  for (const item of items as Array<ModelItem>) {
    const tiers = Array.isArray(item?.cost) ? item.cost : []
    const c = tiers.find((t) => !t?.tier) ?? tiers[0]
    if (!c || typeof c.input !== "number") {
      continue
    }
    const rate: Rate = [c.input, c.output ?? 0, c.cache?.read ?? 0, c.cache?.write ?? 0]
    for (const id of new Set([item.id, item.modelID].filter(Boolean))) {
      rates.set(modelKey(String(item.providerID), String(id)), rate)
    }
  }
  return rates
}
