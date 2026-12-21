import { createEffect, createSignal, onCleanup, untrack } from "solid-js"
import { unreadable } from "../../model/capacity.ts"
import type { ProviderCapacity } from "../../wire/capacity.ts"
import type { UsageApi } from "../../fleet/types.ts"
import { createCapacityCore } from "./capacity-core.ts"
import type { CapacityState } from "./capacity-core.ts"
import type { ScheduleOptions } from "./refresh.ts"

/**
 * The plan limits state. Requests happen only while the view is visible: one when it appears,
 * one per refresh, and on each tick only when the last attempt is five minutes old.
 */
export function useCapacity(
  api: UsageApi,
  options: Pick<ScheduleOptions, "visible" | "refreshMs"> & {
    now: () => number
    enabled?: boolean
  },
) {
  const [state, setState] = createSignal<CapacityState>({ busy: false })
  const [now, setNow] = createSignal(options.now())
  const core = createCapacityCore({
    load: (force) => api.capacity(force),
    now: options.now,
    onChange: setState,
  })
  createEffect(() => {
    if (options.enabled === false) {
      return
    }
    if (options.visible && !options.visible()) {
      return core.close()
    }
    untrack(() => {
      setNow(options.now())
      core.open()
    })
    if (!options.refreshMs) {
      return
    }
    const timer = setInterval(() => {
      setNow(options.now())
      core.tick()
    }, options.refreshMs)
    onCleanup(() => clearInterval(timer))
  })
  onCleanup(() => core.close())

  const providers = (): Array<ProviderCapacity> | undefined =>
    state().data?.providers ?? (state().failed ? unreadable() : undefined)
  return {
    providers,
    /** The last attempt failed, so `providers` (if read before) are old. */
    stale: () => !!state().failed && !!state().data,
    failed: () => state().failed,
    busy: () => state().busy,
    readAt: () => state().readAt,
    now,
    refresh: () => core.refresh(),
  }
}

export type Limits = ReturnType<typeof useCapacity>
