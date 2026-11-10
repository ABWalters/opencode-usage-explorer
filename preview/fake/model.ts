import type { ModelInfo } from "../../src/types.ts"
import { CATALOG, type StoredRow } from "../fixtures/model.ts"

export const tokensOf = (
  r: Pick<StoredRow, "input" | "output" | "reasoning" | "cacheRead" | "cacheWrite">,
) => r.input + r.output + r.reasoning + r.cacheRead + r.cacheWrite

export function modelInfo(key: string): ModelInfo {
  const c = CATALOG.find((m) => m.key === key)
  const at = key.indexOf("/")
  return {
    key,
    provider: key.slice(0, at),
    id: key.slice(at + 1),
    ...(c?.rate ? { rate: c.rate } : {}),
  }
}
