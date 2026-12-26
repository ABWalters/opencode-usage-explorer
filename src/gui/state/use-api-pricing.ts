import { createEffect, createSignal, on, onCleanup } from "solid-js"
import type { Accessor } from "solid-js"
import type { ApiPricingRequest, ApiPricingResult } from "../../wire/api-pricing.ts"

type Key = { server: string; request: ApiPricingRequest } | undefined
type Loaded = { key: string; result: ApiPricingResult }

/** One estimate for the exact active scope. Results from an earlier key are never exposed. */
export function useApiPricing(
  key: Accessor<Key>,
  fetch: (server: string, request: ApiPricingRequest) => Promise<ApiPricingResult>,
) {
  const [loaded, setLoaded] = createSignal<Loaded>()
  const [failed, setFailed] = createSignal<string>()
  const [pending, setPending] = createSignal(false)
  let generation = 0
  const currentKey = () => {
    const value = key()
    return value ? JSON.stringify(value) : undefined
  }
  const run = () => {
    const value = key()
    const id = ++generation
    const tag = currentKey()
    setFailed(undefined)
    if (!value || !tag) {
      setPending(false)
      return
    }
    setPending(true)
    void fetch(value.server, value.request).then(
      (result) => {
        if (id !== generation || tag !== currentKey()) {
          return
        }
        setLoaded({ key: tag, result })
        setPending(false)
      },
      (error: unknown) => {
        if (id !== generation || tag !== currentKey()) {
          return
        }
        setFailed(error instanceof Error ? error.message : String(error))
        setPending(false)
      },
    )
  }
  createEffect(on(key, run))
  onCleanup(() => {
    generation++
  })
  const result = () => {
    const tag = currentKey()
    const value = loaded()
    return tag && value?.key === tag ? value.result : undefined
  }
  return {
    result,
    status: () =>
      result()
        ? undefined
        : failed()
          ? ("unavailable" as const)
          : pending()
            ? ("loading" as const)
            : undefined,
    error: failed,
  }
}
