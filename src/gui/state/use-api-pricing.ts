import { createEffect, createSignal, onCleanup } from "solid-js"
import type { Accessor } from "solid-js"
import type { ApiPricingRequest, ApiPricingResult } from "../../wire/api-pricing.ts"

type Key = { server: string; request: ApiPricingRequest; revision?: number } | undefined
type Loaded = { key: string; result: ApiPricingResult }

export const pricingKeyTag = (value: Key) => (value ? JSON.stringify(value) : undefined)

/** A response can publish only while both its generation and complete key remain current. */
export function createPricingGeneration() {
  let current = 0
  return {
    advance: () => ++current,
    matches: (id: number, tag: string, activeTag: string | undefined) =>
      id === current && tag === activeTag,
    cancel: () => {
      current++
    },
  }
}

/** One estimate for the exact active scope. Results from an earlier key are never exposed. */
export function useApiPricing(
  key: Accessor<Key>,
  fetch: (server: string, request: ApiPricingRequest) => Promise<ApiPricingResult>,
) {
  const [loaded, setLoaded] = createSignal<Loaded>()
  const [failed, setFailed] = createSignal<string>()
  const [pending, setPending] = createSignal(false)
  const generation = createPricingGeneration()
  const currentKey = () => pricingKeyTag(key())
  let activeTag: string | undefined
  const run = (tag: string | undefined) => {
    const value = key()
    const id = generation.advance()
    activeTag = tag
    setLoaded(undefined)
    setFailed(undefined)
    if (!value || !tag) {
      setPending(false)
      return
    }
    setPending(true)
    void fetch(value.server, value.request).then(
      (result) => {
        if (!generation.matches(id, tag, currentKey())) {
          return
        }
        setLoaded({ key: tag, result })
        setPending(false)
      },
      (error: unknown) => {
        if (!generation.matches(id, tag, currentKey())) {
          return
        }
        setFailed(error instanceof Error ? error.message : String(error))
        setPending(false)
      },
    )
  }
  createEffect(() => {
    const tag = currentKey()
    if (tag !== activeTag) {
      run(tag)
    }
  })
  onCleanup(() => {
    generation.cancel()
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
