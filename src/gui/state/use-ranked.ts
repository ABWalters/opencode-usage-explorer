import { createEffect, createSignal, on, onCleanup } from "solid-js"
import type { Accessor } from "solid-js"
import type { Call, SortKey } from "../../wire/tools.ts"
import type { CallsPage } from "../../wire/tools.ts"
import { createLatestRequest } from "./latest-request.ts"
import type { ListFn } from "./use-tool-calls.ts"

/** Calls per page of the ranked list: "Show more" asks for the next one. */
export const RANK_PAGE = 10

export type Ranking = { sort: SortKey; tool?: string; group?: string; failedOnly?: boolean }
export type RankedTotals = { n: number; ms: number; tok: number }

/**
 * The ranked call list, page by page: a new ranking (sort, tool or group) starts over from the top,
 * and "Show more" appends the next page. A page that finishes after a newer request began is dropped.
 */
export function useRanked(
  list: ListFn,
  query: Accessor<Ranking>,
  onTotals?: (totals: RankedTotals | undefined) => void,
) {
  const [calls, setCalls] = createSignal<Array<Call>>([])
  const [total, setTotal] = createSignal<number>()
  const [totals, setTotals] = createSignal<RankedTotals>()
  const [error, setError] = createSignal<string>()
  const [loading, setLoading] = createSignal(false)
  const latest = createLatestRequest()
  onCleanup(() => latest.cancel())

  const fetchFrom = (offset: number) => {
    setLoading(true)
    const page: Promise<CallsPage> = list({ ...query(), offset, limit: RANK_PAGE })
    latest.track(
      page,
      (p) => {
        setCalls((prev) => (offset === 0 ? p.calls : [...prev, ...p.calls]))
        setTotal(p.total)
        const aggregate = { n: p.total, ms: p.ms, tok: p.tok }
        setTotals(aggregate)
        onTotals?.(aggregate)
        setError(undefined)
        setLoading(false)
      },
      (message) => {
        setError(message)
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
        setTotals(undefined)
        onTotals?.(undefined)
        fetchFrom(0)
      },
    ),
  )

  return {
    calls,
    total,
    totals,
    error,
    loading,
    more: () => !loading() && fetchFrom(calls().length),
    retry: () => fetchFrom(calls().length),
  }
}
