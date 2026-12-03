import type { ModelInfo, Rate } from "../types.ts"
import { MODELS_MAX } from "../wire/shared.ts"

/** The entry that stands for every model past the list bound. */
export const OTHER_KEY = "other/other"

/**
 * A model list that never grows past `MODELS_MAX`: the caller's order first (so colours match the
 * rest of the view), then models as they are seen. Once the list is full, every further model
 * shares the last entry, "other", so an index is always valid and the response always fits.
 */
export function createModelIndex(requested: string[], rates: Map<string, Rate>) {
  const models: ModelInfo[] = []
  const index = new Map<string, number>()
  const make = (key: string): ModelInfo => {
    const at = key.indexOf("/")
    const rate = rates.get(key)
    return { key, provider: key.slice(0, at), id: key.slice(at + 1), ...(rate ? { rate } : {}) }
  }
  const indexOf = (key: string): number => {
    const known = index.get(key)
    if (known !== undefined) return known
    if (models.length >= MODELS_MAX - 1 && key !== OTHER_KEY) return indexOf(OTHER_KEY)
    index.set(key, models.length)
    models.push(make(key))
    return models.length - 1
  }
  for (const key of requested) indexOf(key)
  return { models, indexOf }
}
