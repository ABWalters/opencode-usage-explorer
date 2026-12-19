import { CONTRACT_VERSION } from "../wire/info.ts"
import { isMethodNotFound, reasonOf } from "./errors.ts"
import type { ServerView } from "./source.ts"
import { PROBE_TIMEOUT_MS, withTimeout } from "./timeout.ts"
import type { Machine } from "./types.ts"

/** A machine as the probe found it. An online one carries the key of the database it reads. */
export type Probe = { machine: Machine; dbKey?: string }

const offline = (server: string, name: string, reason: string): Probe => ({
  machine: { server, name, online: false, reason },
})

/** Shown for a server that predates `info`, or speaks another contract version. */
const UPDATE_REASON = "Update Usage Explorer on this machine"

/**
 * Asks one listed server who it is. Never rejects: a failure, or no answer in time, is an offline
 * machine. A server whose `info` is missing or has another contract version is offline with the
 * update reason, not with the error it would otherwise give.
 */
export async function probe(
  id: string,
  view: ServerView | undefined,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<Probe> {
  if (!view) {
    return offline(id, id, "not connected")
  }
  if (!view.compatible) {
    return offline(id, view.name, "incompatible version")
  }
  try {
    const info = await withTimeout(view.rpc.info({}), timeoutMs, view.name)
    if (info.contractVersion !== CONTRACT_VERSION) {
      return offline(id, view.name, UPDATE_REASON)
    }
    return {
      machine: {
        server: id,
        name: info.host,
        online: true,
        fillApiPricing: info.fillApiPricing,
      },
      dbKey: info.dbKey,
    }
  } catch (error) {
    if (isMethodNotFound(error)) {
      return offline(id, view.name, UPDATE_REASON)
    }
    return offline(id, view.name, reasonOf(error))
  }
}
