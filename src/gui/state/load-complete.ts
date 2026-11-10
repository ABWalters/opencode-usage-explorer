import { type Accessor, createEffect, on, onCleanup } from "solid-js"
import { createLoad } from "./load.ts"
import { createRetry } from "./until-complete.ts"

/**
 * A `createLoad` whose answer says whether it is whole (`complete`). A partial answer (the server is
 * still indexing older days) is asked for again, with a pause, until it is whole. The re-asks are
 * background polls (`load.quiet`): they never dim the view. A new request starts the count of
 * retries over.
 */
export function createCompleteLoad<K, V extends { complete: boolean }>(
  key: Accessor<K | undefined>,
  fetch: (key: K) => Promise<V>,
) {
  const retry = createRetry(() => load.repoll())
  // Only the newest request may settle. `createLoad` drops every other answer; a stale one must not
  // schedule a re-poll either, since that would cancel the newer, user-triggered request.
  let newest = 0
  const load = createLoad(key, (k) => {
    const id = ++newest
    const started = performance.now()
    return fetch(k).then((data) => {
      if (id === newest) retry.settle(data.complete, performance.now() - started)
      return data
    })
  })
  createEffect(on(key, () => retry.reset(), { defer: true }))
  onCleanup(() => retry.reset())
  return load
}
