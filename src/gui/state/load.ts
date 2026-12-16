import { createEffect, createSignal, on, onCleanup } from "solid-js"
import type { Accessor } from "solid-js"
import { errorMessage } from "./error-message.ts"

/**
 * Loads on mount and whenever `key` changes (an `undefined` key loads nothing). A load that finishes
 * after a newer one started is dropped. The previous data stays in `data` while the next loads, so the
 * view can dim it instead of blanking; an error leaves it in place too.
 */
export function createLoad<K, V>(key: Accessor<K | undefined>, fetch: (key: K) => Promise<V>) {
  const [data, setData] = createSignal<V>()
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(false)
  let seq = 0
  const run = () => {
    const k = key()
    const id = ++seq
    if (k === undefined) {
      return setLoading(false)
    }
    setLoading(true)
    fetch(k).then(
      (value) => {
        if (id !== seq) {
          return
        }
        setData(() => value)
        setError(undefined)
        setLoading(false)
      },
      (error_: unknown) => {
        if (id !== seq) {
          return
        }
        setError(errorMessage(error_))
        setLoading(false)
      },
    )
  }
  createEffect(on(key, () => run()))
  onCleanup(() => seq++)
  return {
    data,
    error,
    loading,
    retry: run,
    /** The periodic refresh: asks again only after a failure, else leaves it be. */
    refresh: () => void (error() && run()),
  }
}

type GateTiming = {
  /** Wait this long before showing anything, so a fast load never flashes a loader. */
  delay: number
  /** Once shown, keep it at least this long, so a loader that did appear doesn't blink out. */
  min: number
}

/** The usual numbers for a first load: nothing under 150 ms, and a loader that appears stays for 400 ms. */
export const FIRST_LOAD: GateTiming = { delay: 150, min: 400 }
/** For dimming old content while a reload runs: a delay, but no hold, since brief dimming is not a flicker. */
export const RELOAD: GateTiming = { delay: 150, min: 0 }

/** Timers as the host provides them; `Timer` is whatever `set` returns and `clear` takes. */
export type Scheduler<Timer = unknown> = {
  now: () => number
  set: (fn: () => void, ms: number) => Timer
  clear: (timer: Timer) => void
}

/**
 * The timing rule behind a loading state, free of any UI framework. `set(true)` when work starts and
 * `set(false)` when it ends; `onChange(shown)` says whether the loader should be on screen. It appears
 * after `delay` if the work is still running, and once on screen it stays until `min` has passed.
 */
export function createGateCore<Timer>(
  timing: GateTiming,
  onChange: (shown: boolean) => void,
  clock: Scheduler<Timer>,
) {
  let shown = false
  let shownAt = 0
  let timer: Timer | undefined
  const show = (value: boolean) => {
    if (value === shown) {
      return
    }
    shown = value
    onChange(shown)
  }
  const cancel = () => {
    if (timer !== undefined) {
      clock.clear(timer)
    }
    timer = undefined
  }
  return {
    set(active: boolean) {
      cancel()
      if (active) {
        if (shown) {
          return
        }
        timer = clock.set(() => {
          timer = undefined
          shownAt = clock.now()
          show(true)
        }, timing.delay)
      } else if (shown) {
        const wait = shownAt + timing.min - clock.now()
        if (wait <= 0) {
          return show(false)
        }
        timer = clock.set(() => {
          timer = undefined
          show(false)
        }, wait)
      }
    },
    dispose: cancel,
  }
}

/** Whether a loader for `active` work should be on screen, with the show delay and minimum hold of `timing`. */
export function createGate(active: Accessor<boolean>, timing: GateTiming): Accessor<boolean> {
  const [shown, setShown] = createSignal(false)
  const core = createGateCore(timing, setShown, {
    now: () => Date.now(),
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (id) => clearTimeout(id),
  })
  createEffect(on(active, (value) => core.set(value)))
  onCleanup(core.dispose)
  return shown
}
