import type { Capacity, ProviderCapacity } from "../types.ts"
import type { ServerView } from "./source.ts"
import { CALL_TIMEOUT_MS, withTimeout } from "./timeout.ts"

/** Another machine may hold the sign-in this one lacks. A failure is not asked again elsewhere. */
const missing = (p: ProviderCapacity) =>
  p.state === "signed-out" || (p.state === "error" && p.reason === "unsupported")

/**
 * Plan limits belong to the accounts, so no machine is chosen: the first server (local first)
 * answers, and a provider it cannot read is taken from the next server that can. A server that
 * rejects or does not answer in time is skipped; the call rejects only when every one did.
 */
export async function readCapacity(
  views: ServerView[],
  force: boolean,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<Capacity> {
  let result: Capacity | undefined
  let failure: unknown
  for (const view of views) {
    let answer: Capacity
    try {
      const asked = view.rpc.capacity(force ? { force } : {})
      answer = (await withTimeout(asked, timeoutMs, view.name)) as Capacity
    } catch (error) {
      failure = error
      continue
    }
    const base = result
    result = base
      ? {
          ...base,
          providers: base.providers.map((p) =>
            missing(p) ? (answer.providers.find((q) => q.id === p.id && q.state === "ok") ?? p) : p,
          ),
        }
      : answer
    if (!result.providers.some(missing)) break
  }
  if (!result) throw failure ?? new Error("No machine is online")
  return result
}
