import { modelOf, OTHER_KEY } from "../model/model-key.ts"
import type { ModelInfo, Rate } from "../wire/shared.ts"
import { MODELS_MAX } from "../wire/shared.ts"

/**
 * A model list that never grows past `MODELS_MAX`: the caller's order first (so colours match the
 * rest of the view), then models as they are seen. Once the list is full, every further model
 * shares the last entry, "other", so an index is always valid and the response always fits.
 */
export function createModelIndex(requested: Array<string>, rates: Map<string, Rate>) {
  const models: Array<ModelInfo> = []
  const index = new Map<string, number>()
  const indexOf = (key: string): number => {
    const known = index.get(key)
    if (known !== undefined) {
      return known
    }
    if (models.length >= MODELS_MAX - 1 && key !== OTHER_KEY) {
      return indexOf(OTHER_KEY)
    }
    index.set(key, models.length)
    models.push(modelOf(key, rates.get(key)))
    return models.length - 1
  }
  for (const key of requested) {
    indexOf(key)
  }
  return { models, indexOf }
}
