import { createSignal } from "solid-js"
import type { Totals } from "../../types.ts"
import { errorMessage } from "./error-message.ts"
import { createGate, FIRST_LOAD } from "./load.ts"
import { createRetry } from "./until-complete.ts"

/**
 * The Totals data of one machine. `start` loads it; a load that finishes after `reset`, `cancel`
 * or a newer load is dropped. `skeleton` covers the first load only.
 */
export function useTotals() {
  const [data, setData] = createSignal<Totals>()
  const [error, setError] = createSignal<string>()
  let seq = 0
  let last: ((tz: string) => Promise<Totals>) | undefined
  // A partial Totals (the server is still indexing older days) is asked for again until it is whole.
  const retry = createRetry(() => last && start(last))
  const drop = () => ++seq
  const start = (load: (tz: string) => Promise<Totals>) => {
    const id = ++seq
    last = load
    retry.stop()
    // A retry after a failed first load is a first load again: show the skeleton, not the old error.
    if (!data()) setError(undefined)
    const started = performance.now()
    load(Intl.DateTimeFormat().resolvedOptions().timeZone).then(
      (value) => {
        if (id !== seq) return
        setData(value)
        setError(undefined)
        retry.settle(value.complete, performance.now() - started)
      },
      (e: unknown) => {
        if (id === seq) setError(errorMessage(e))
      },
    )
  }
  const reset = () => {
    drop()
    retry.reset()
    setData(undefined)
    setError(undefined)
  }

  // First load only: nothing for 150 ms, then the skeleton, kept for 400 ms so it never blinks.
  const skeleton = createGate(() => !data() && !error(), FIRST_LOAD)
  /** The data once it may be drawn: never while the first-load skeleton is on screen. */
  const ready = () => (skeleton() ? undefined : data())
  /** True while the shown data is partial: older days are still being indexed. */
  const indexing = () => data()?.complete === false
  const cancel = () => {
    drop()
    retry.stop()
  }
  return { data, error, skeleton, ready, indexing, start, reset, cancel }
}
