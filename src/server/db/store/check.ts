import type { CacheSums } from "../../../model/cache-report.ts"
import { cacheTotal, usageByModel } from "./query.ts"
import type { Window } from "./query.ts"
import { liveStore, openReadyStore, openSource } from "./sync.ts"

/**
 * The figures `sync --check` compares. The stored side reads the store as it is; the live side
 * builds a store from scratch in memory for the same window, with the same refresh and rules.
 */
export function storeFigures(
  sourcePath: string,
  dir: string,
  window: Window,
): { usage: Array<{ key: string; tokens: number; cost: number }>; cache: CacheSums } {
  const store = openReadyStore(sourcePath, dir)
  try {
    return { usage: usageByModel(store, window), cache: cacheTotal(store, window) }
  } finally {
    store.close()
  }
}

export function liveCacheFigures(sourcePath: string, now: number, window: Window): CacheSums {
  const source = openSource(sourcePath)
  try {
    const fresh = liveStore(source, sourcePath, now)
    try {
      return cacheTotal(fresh, window)
    } finally {
      fresh.close()
    }
  } finally {
    source.close()
  }
}
