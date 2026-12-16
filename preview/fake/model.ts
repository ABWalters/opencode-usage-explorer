import { modelOf } from "../../src/model/model-key.ts"
import type { ModelInfo } from "../../src/wire/shared.ts"
import { CATALOG } from "../fixtures/model.ts"

export function modelInfo(key: string): ModelInfo {
  const c = CATALOG.find((m) => m.key === key)
  return modelOf(key, c?.rate)
}
