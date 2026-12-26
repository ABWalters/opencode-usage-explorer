import type { ModelInfo, Rate } from "../wire/shared.ts"

/** The key of a model: `provider/id`. */
export const modelKey = (provider: string, id: string) => `${provider}/${id}`

/** The model a key names, with its price when known. */
export function modelOf(key: string, rate?: Rate): ModelInfo {
  const at = key.indexOf("/")
  return { key, provider: key.slice(0, at), id: key.slice(at + 1), ...(rate ? { rate } : {}) }
}

/** The entry that stands for every model past the list bound. */
export const OTHER_KEY = modelKey("other", "other")
/** Pricing and exact parent-group identity for the synthetic overflow bucket only. */
export const MODEL_OVERFLOW_KEY = modelKey("other", "__usage_explorer_overflow__")
export const OTHER_MODEL = { ...modelOf(OTHER_KEY), other: true as const }
