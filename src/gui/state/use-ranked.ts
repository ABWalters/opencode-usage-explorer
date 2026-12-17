import { createEffect, createSignal, on } from "solid-js"
import type { Accessor } from "solid-js"
import type { Call, SortKey } from "../../wire/tools.ts"
import type { CallsPage } from "../../wire/tools.ts"
import { errorMessage } from "./error-message.ts"
import type { ListFn } from "./use-tool-calls.ts"

/** Calls per page of the ranked list: "Show more" asks for the next one. */
export const RANK_PAGE = 10

export type Ranking = { sort: SortKey; tool?: string; group?: string }

/**
 * The ranked call list, page by page: a new ranking (sort, tool or group) starts over from the top,
 * and "Show more" appends the next page. A page that finishes after a newer request began is dropped.
 */
export function useRanked(list: ListFn, query: Accessor<Ranking>) {
  const [calls, setCalls] = createSignal<Array<Call>>([])
  const [total, setTotal] = createSignal<number>()
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(false)
  let seq = 0

  const fetchFrom = (offset: number) => {
    const id = ++seq
    setLoading(true)
    const page: Promise<CallsPage> = list({ ...query(), offset, limit: RANK_PAGE })
    page.then(
      (p) => {
        if (id !== seq) {
          return
        }
        setCalls((prev) => (offset === 0 ? p.calls : [...prev, ...p.calls]))
        setTotal(p.total)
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

  createEffect(
    on(
      () => JSON.stringify(query()),
      () => {
        setCalls([])
        setTotal(undefined)
        fetchFrom(0)
      },
    ),
  )

  return {
    calls,
    total,
    error,
    loading,
    more: () => !loading() && fetchFrom(calls().length),
    retry: () => fetchFrom(calls().length),
  }
}
