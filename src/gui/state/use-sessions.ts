import { createEffect, createMemo, createSignal, on } from "solid-js"
import type { Accessor } from "solid-js"
import type { DetailTab } from "../../model/detail-tabs.ts"
import type { Range } from "../../model/range.ts"
import type { CallsPage, CallsRequest, ToolBreakdown, ToolCallsRequest } from "../../wire/tools.ts"
import type { Metric } from "../../model/unit.ts"
import type { ModelInfo } from "../../wire/shared.ts"
import type {
  SessionDay,
  SessionDayRequest,
  SessionRequest,
  SessionSummary,
} from "../../wire/session.ts"
import type { SessionListItem, SessionsData, SessionsRequest } from "../../wire/sessions.ts"
import { createGate, createLoad, FIRST_LOAD, RELOAD } from "./load.ts"
import { TOP_ROWS, TOP_WIDE } from "./ui.ts"
import { useToolCalls } from "./use-tool-calls.ts"

/** How many sessions to ask for: the most the list or the map can show. */
const LIMIT = TOP_WIDE

const sameJson = <T>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b)

type SessionsSource = {
  list: (req: SessionsRequest) => Promise<SessionsData>
  detail: (req: SessionRequest) => Promise<SessionSummary>
  day: (req: SessionDayRequest) => Promise<SessionDay>
  toolCalls: (req: ToolCallsRequest) => Promise<ToolBreakdown>
  toolCallList: (req: CallsRequest) => Promise<CallsPage>
}

type SessionsInput = {
  /** The Totals model list: its order sets the colours and the model filter. */
  models: Accessor<Array<ModelInfo>>
  range: Accessor<Range>
  metric: Accessor<Metric>
  narrow: Accessor<boolean>
  /** Changes on every periodic refresh: a list that failed is asked for again. */
  refreshed: Accessor<unknown>
}

/**
 * Group by Session's state: the top sessions in range and the selected session's detail. One
 * session is always selected. A session that leaves the list gives way to the first.
 */
export function useSessions(source: SessionsSource, input: SessionsInput) {
  const request = createMemo<SessionsRequest | undefined>(
    () => {
      return {
        from: input.range().start,
        to: input.range().end,
        models: input.models().map((m) => m.key),
        limit: LIMIT,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }
    },
    undefined,
    { equals: sameJson },
  )
  const list = createLoad(request, (req) => source.list(req))
  createEffect(on(input.refreshed, list.refresh, { defer: true }))
  // First load: nothing for 150 ms, then the skeleton, held for 400 ms. A reload over data on
  // screen only dims it, after 150 ms.
  const listSkeleton = createGate(() => !list.data() && !list.error(), FIRST_LOAD)
  const listDim = createGate(() => list.loading() && !!list.data(), RELOAD)

  const ranked = createMemo(() => {
    const data = list.data()
    if (!data) {
      return { top: [] as Array<SessionListItem>, total: 0 }
    }
    const m = input.metric()
    const all = data.sessions
      .filter((s) => s[m] > 0)
      .sort((a, b) => b[m] - a[m] || a.first - b.first)
    return { top: all.slice(0, input.narrow() ? TOP_ROWS : TOP_WIDE), total: data.total[m] }
  })

  const [picked, setPicked] = createSignal<string | null>(null)
  /** A picked session may be any listed one, such as a map block outside the ranked rows. */
  const current = createMemo<SessionListItem | null>(() => {
    const id = picked()
    const listed = list.data()?.sessions ?? []
    return listed.find((s) => s.id === id) ?? ranked().top[0] ?? null
  })

  /** The detail tab the user picked; it stays while other sessions are selected. */
  const [detailTab, setDetailTab] = createSignal<DetailTab | null>(null)

  const detailKey = createMemo<SessionRequest | undefined>(
    () => {
      const c = current()
      return c
        ? {
            id: c.id,
            models: input.models().map((m) => m.key),
            tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }
        : undefined
    },
    undefined,
    { equals: sameJson },
  )
  const detail = createLoad(detailKey, (req) => source.detail(req))
  const detailSkeleton = createGate(() => !detail.data() && !detail.error(), FIRST_LOAD)
  const detailDim = createGate(() => detail.loading() && !!detail.data(), RELOAD)
  /** The list entry the detail on screen belongs to: the selected one, or the previous one while the next loads. */
  const detailTop = (): SessionListItem => {
    const id = detail.data()?.id
    const top = ranked().top.find((s) => s.id === id) ?? current()
    if (!top) {
      throw new Error("No session is selected, so there is no detail to show.")
    }
    return top
  }

  /** Per-call tool data, loaded only while the Tool calls tab is open. */
  const tools = useToolCalls({ breakdown: source.toolCalls, list: source.toolCallList }, () =>
    detailTab() === "tools" ? detail.data()?.id : undefined,
  )

  return {
    listReady: () => !!list.data() && !listSkeleton(),
    listSkeleton,
    listError: list.error,
    listDim,
    listLoading: list.loading,
    retryList: list.retry,
    /** The sessions the list shows, largest first, and how many had usage in the range. */
    rows: () => ranked().top,
    /** Every session the read listed (the map draws its largest), before the list's cut. */
    listed: () => list.data()?.sessions ?? [],
    /** The token count includes sessions with no recorded cost and is the all-session count. */
    allTotal: () => list.data()?.total.tokens ?? 0,
    total: () => ranked().total,
    current,
    pick: (id: string) => setPicked(id),
    detailReady: () => !detail.error() && !!detail.data() && !detailSkeleton(),
    detailSkeleton,
    detailError: detail.error,
    detailDim,
    retryDetail: detail.retry,
    /** Only read while `detailReady` is true. */
    detailData: (): SessionSummary => {
      const data = detail.data()
      if (!data) {
        throw new Error("The session detail has not loaded yet.")
      }
      return data
    },
    detailTop,
    /** One day of the selected session, for the Timeline tab's day view. */
    loadDay: source.day,
    detailTab,
    setDetailTab,
    tools,
  }
}

export type SessionsState = ReturnType<typeof useSessions>
