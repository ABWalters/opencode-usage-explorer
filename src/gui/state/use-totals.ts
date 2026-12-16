import { createSignal } from "solid-js"
import type { Totals } from "../../wire/totals.ts"
import { errorMessage } from "./error-message.ts"
import { createGate, FIRST_LOAD } from "./load.ts"

/**
 * The Totals data of one machine. `start` loads it; a load that finishes after `reset`, `cancel`
 * or a newer load is dropped. `skeleton` covers the first load only.
 */
export function useTotals() {
  const [data, setData] = createSignal<Totals>()
  const [error, setError] = createSignal<string>()
  let seq = 0
  const drop = () => void ++seq
  const start = (load: (tz: string) => Promise<Totals>) => {
    const id = ++seq
    // A retry after a failed first load is a first load again: show the skeleton, not the old error.
    if (!data()) setError(undefined)
    load(Intl.DateTimeFormat().resolvedOptions().timeZone).then(
      (value) => {
        if (id !== seq) return
        setData(value)
        setError(undefined)
      },
      (e: unknown) => {
        if (id === seq) setError(errorMessage(e))
      },
    )
  }
  const reset = () => {
    drop()
    setData(undefined)
    setError(undefined)
  }

  // First load only: nothing for 150 ms, then the skeleton, kept for 400 ms so it never blinks.
  const skeleton = createGate(() => !data() && !error(), FIRST_LOAD)
  /** The data once it may be drawn: never while the first-load skeleton is on screen. */
  const ready = () => (skeleton() ? undefined : data())
  return { data, error, skeleton, ready, start, reset, cancel: drop }
}
