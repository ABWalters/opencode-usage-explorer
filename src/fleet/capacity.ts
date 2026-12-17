import type { Capacity, ProviderCapacity } from "../wire/capacity.ts"
import { reasonOf } from "./errors.ts"
import type { ServerView } from "./source.ts"
import { CALL_TIMEOUT_MS, withTimeout } from "./timeout.ts"

/** Another machine may hold the sign-in this one lacks. A failure is not asked again elsewhere. */
const missing = (p: ProviderCapacity) =>
  p.state === "signed-out" || (p.state === "error" && p.reason === "unsupported")

/** Keeps `base`, but takes each provider it lacks from `answer` when `answer` can read it. */
const merge = (base: Capacity, answer: Capacity): Capacity => ({
  ...base,
  providers: base.providers.map((p) =>
    missing(p) ? (answer.providers.find((q) => q.id === p.id && q.state === "ok") ?? p) : p,
  ),
})

/**
 * Plan limits belong to the accounts, so no machine is chosen: the first server (local first)
 * answers, and a provider it cannot read is taken from the next server that can. A server that
 * rejects or does not answer in time is skipped; the call rejects only when every one did.
 */
export async function readCapacity(
  views: Array<ServerView>,
  force: boolean,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<Capacity> {
  let result: Capacity | undefined
  let failure: unknown
  for (const view of views) {
    let answer: Capacity
    try {
      const asked = view.rpc.capacity(force ? { force } : {})
      answer = await withTimeout(asked, timeoutMs, view.name)
    } catch (error) {
      failure = error
      continue
    }
    result = result ? merge(result, answer) : answer
    if (!result.providers.some(missing)) {
      break
    }
  }
  if (!result) {
    throw new Error(failure === undefined ? "No machine is online" : reasonOf(failure), {
      cause: failure,
    })
  }
  return result
}
