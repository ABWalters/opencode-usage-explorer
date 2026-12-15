import { readMeta } from "../meta.ts"
import type { Reader } from "./serve.ts"

/**
 * The reads the Worker answers by name. `meta` is the session list; the usage readers join it
 * when they move off the main thread.
 */
export const readers: Record<string, Reader> = {
  meta: (db) => readMeta(db),
}
