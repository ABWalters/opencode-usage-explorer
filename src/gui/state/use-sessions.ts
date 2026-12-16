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
import { createField } from "./field.ts"
import { createGate, createLoad, FIRST_LOAD, RELOAD } from "./load.ts"
import { TOP_ROWS } from "./ui.ts"
import { useToolCalls } from "./use-tool-calls.ts"

/** How many sessions the grid tries to draw: fewer in a narrow panel, where blocks get small. */
const TOP_WIDE = 20
/** How many sessions to ask for per metric; the grid shows fewer. */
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
  model: Accessor<number | null>
  narrow: Accessor<boolean>
  /** Changes on every periodic refresh: a list that failed is asked for again. */
  refreshed: Accessor<unknown>
}

/**
 * The Sessions view's state: the top sessions in range, the block field and the selected session's
 * detail. One session is always selected. A session that leaves the field gives way to the first.
 */
export function useSessions(source: SessionsSource, input: SessionsInput) {
  const request = createMemo<SessionsRequest | undefined>(
    () => {
      const i = input.model()
      const model = i === null ? undefined : input.models()[i]?.key
      return {
        from: input.range().start,
        to: input.range().end,
        models: input.models().map((m) => m.key),
        ...(model ? { model } : {}),
        limit: LIMIT,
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

  const top = createMemo(() => {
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
  const field = createField(() => top().top, input.metric)

  const [picked, setPicked] = createSignal<string | null>(null)
  const current = createMemo<SessionListItem | null>(() => {
    const shown = field.boxes()
    return (shown.find((b) => b.s.id === picked()) ?? shown[0])?.s ?? null
  })

  /** The detail tab the user picked; it stays while other sessions are selected. */
  const [detailTab, setDetailTab] = createSignal<DetailTab>("drivers")

  const detailKey = createMemo<SessionRequest | undefined>(
    () => {
      const c = current()
      return c ? { id: c.id, models: input.models().map((m) => m.key) } : undefined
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
    const top = field.boxes().find((b) => b.s.id === id)?.s ?? current()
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
    total: () => top().total,
    shown: field.shown,
    boxes: field.boxes,
    height: field.height,
    observeField: field.observe,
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
