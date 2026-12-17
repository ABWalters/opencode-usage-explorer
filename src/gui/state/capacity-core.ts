import { errorMessage } from "./error-message.ts"
import type { Capacity } from "../../wire/capacity.ts"
import { MINUTE } from "../../shared/time.ts"

/** A reading this old is read again on the next tick. */
export const RECHECK_MS = 5 * MINUTE

export type CapacityState = {
  data?: Capacity
  /** When `data` was read here, ms. */
  readAt?: number
  /** The last attempt failed: `data`, if any, is old. */
  failed?: string
  busy: boolean
}

/**
 * When capacity is read, free of any UI framework. `open` (the view appears) and `refresh` (the
 * button) always read; `tick` reads only when the last attempt, good or not, is `RECHECK_MS` old;
 * `close` (the view hides) drops a read in flight and stops everything until `open`.
 */
export function createCapacityCore(deps: {
  load: (force: boolean) => Promise<Capacity>
  now: () => number
  onChange: (state: CapacityState) => void
}) {
  let state: CapacityState = { busy: false }
  let seq = 0
  let open = false
  let attemptedAt: number | undefined
  const set = (next: Partial<CapacityState>) => {
    state = { ...state, ...next }
    deps.onChange(state)
  }
  const run = (force: boolean) => {
    const id = ++seq
    set({ busy: true })
    deps.load(force).then(
      (data) => {
        if (id !== seq) {
          return
        }
        attemptedAt = deps.now()
        set({ data, readAt: attemptedAt, failed: undefined, busy: false })
      },
      (error: unknown) => {
        if (id !== seq) {
          return
        }
        attemptedAt = deps.now()
        set({ failed: errorMessage(error), busy: false })
      },
    )
  }
  return {
    open() {
      open = true
      run(false)
    },
    tick() {
      if (!open || state.busy) {
        return
      }
      if (attemptedAt === undefined || deps.now() - attemptedAt >= RECHECK_MS) {
        run(false)
      }
    },
    refresh() {
      if (open && !state.busy) {
        run(true)
      }
    },
    close() {
      open = false
      seq++
      if (state.busy) {
        set({ busy: false })
      }
    },
  }
}
