import { createMemo } from "solid-js"
import type { Accessor } from "solid-js"
import type { CallsPage, CallsRequest, ToolBreakdown, ToolCallsRequest } from "../../wire/tools.ts"
import { createGate, createLoad, FIRST_LOAD } from "./load.ts"

/** A page request for the open session: everything in `CallsRequest` but the session id. */
type ListQuery = Omit<CallsRequest, "id">
export type ListFn = (query: ListQuery) => Promise<CallsPage>

type ToolCallsSource = {
  breakdown: (req: ToolCallsRequest) => Promise<ToolBreakdown>
  list: (req: CallsRequest) => Promise<CallsPage>
}

/**
 * The selected session's tool-call breakdown. Loads when `id` is set (the Tool calls tab is open on
 * a loaded session) and again whenever it changes; a session left behind is never shown. `list`
 * pages through the session's calls; its results are kept per session and request, so reopening a
 * row or a page is instant. Keeping them ends when the session changes.
 */
export function useToolCalls(source: ToolCallsSource, id: Accessor<string | undefined>) {
  const key = createMemo<ToolCallsRequest | undefined>(
    () => {
      const value = id()
      return value ? { id: value } : undefined
    },
    undefined,
    { equals: (a, b) => a?.id === b?.id },
  )
  const load = createLoad(key, source.breakdown)
  const data = () => {
    const d = load.data()
    return d && d.id === id() ? d : undefined
  }
  const skeleton = createGate(() => !!key() && !data() && !load.error(), FIRST_LOAD)

  let owner: string | undefined
  let pages = new Map<string, Promise<CallsPage>>()
  const list: ListFn = (query) => {
    const session = id()
    if (!session) {
      return Promise.reject(new Error("No session selected"))
    }
    if (session !== owner) {
      owner = session
      pages = new Map()
    }
    const k = JSON.stringify(query)
    const hit = pages.get(k)
    if (hit) {
      return hit
    }
    const fresh = source.list({ id: session, ...query })
    pages.set(k, fresh)
    // A failed page is not kept, so the next request tries again.
    fresh.catch(() => pages.delete(k))
    return fresh
  }

  return { data, error: load.error, skeleton, retry: load.retry, list }
}

export type ToolCallsState = ReturnType<typeof useToolCalls>
