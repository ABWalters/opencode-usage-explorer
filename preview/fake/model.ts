import { modelOf } from "../../src/model/model-key.ts"
import type { ModelInfo } from "../../src/types.ts"
import { CATALOG, type StoredRow } from "../fixtures/model.ts"

export function modelInfo(key: string): ModelInfo {
  const c = CATALOG.find((m) => m.key === key)
  return modelOf(key, c?.rate)
}
