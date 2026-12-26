import { createEffect, createMemo, on, Show } from "solid-js"
import { sessionBlocks, sessionMapNote } from "../../model/session-map.ts"
import type { Metric } from "../../model/unit.ts"
import type { SessionsState } from "../state/use-sessions.ts"
import type { TotalsModel } from "../state/totals-model.ts"
import type { Usage } from "../state/use-usage.ts"
import { rippleCols } from "../state/ui.ts"
import { Async } from "../ui/async.tsx"
import { FailedNotice } from "../ui/failed.tsx"
import { SessionDetailPanel } from "./detail.tsx"
import { SessionList } from "./session-list.tsx"
import { SessionMap } from "./map.tsx"
import type { ApiPricingResult } from "../../wire/api-pricing.ts"

/**
 * Group by Session: a period-ranked map, the ranked list and the selected session's detail.
 */
export function Sessions(props: {
  state: SessionsState
  model: TotalsModel
  metric: Metric
  narrow: boolean
  /** The totals for another period are loading. */
  loading: boolean
  agentColor: (name: string) => string
  pricingEnabled: boolean
  pricing: () => ApiPricingResult | undefined
  pricingStatus?: "loading" | "unavailable"
  apiPricing: Usage["apiPricing"]
}) {
  const s = props.state
  let mapRoot: HTMLElement | undefined
  let detailRoot: HTMLElement | undefined
  let invokingTileId: string | undefined
  let invokingTile: HTMLButtonElement | undefined
  let pendingFocusId: string | undefined
  const items = createMemo(() => {
    return sessionBlocks(s.listed(), props.metric, 20)
  })
  const note = (drawn: number) => {
    return sessionMapNote(drawn, s.allTotal(), props.metric)
  }
  const focusHeading = (id: string) => {
    if (!s.detailReady() || s.detailData().id !== id) {
      return
    }
    if (document.activeElement !== invokingTile) {
      pendingFocusId = undefined
      return
    }
    detailRoot?.querySelector<HTMLElement>("h3")?.focus()
    pendingFocusId = undefined
  }
  createEffect(
    on(
      () => (s.detailReady() ? s.detailData().id : undefined),
      (id) => {
        if (id && id === pendingFocusId) {
          focusHeading(id)
        }
      },
    ),
  )
  const pickSession = (id: string, opener: HTMLButtonElement) => {
    invokingTileId = id
    invokingTile = opener
    pendingFocusId = id
    s.pick(id)
    focusHeading(id)
  }
  const returnToMap = () => {
    pendingFocusId = undefined
    const target =
      [...(mapRoot?.querySelectorAll<HTMLButtonElement>(".tu-block") ?? [])].find(
        (tile) => tile.dataset.sessionId === invokingTileId,
      ) ?? mapRoot?.querySelector<HTMLButtonElement>(".tu-block")
    target?.focus()
  }
  const onDetailKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      returnToMap()
    }
  }
  return (
    <div class="tu-explorer">
      <Async
        ready={s.listReady()}
        error={s.listError()}
        skeleton={s.listSkeleton()}
        cols={rippleCols(props.narrow)}
        rows={8}
        loading="Loading sessions"
        failed="Couldn't load sessions"
        retry={s.retryList}
      >
        <div class="tu-grid-wrap" data-loading={s.listDim() || undefined}>
          <Show when={s.listError()}>
            {(message) => (
              <FailedNotice label="Refresh failed" message={message()} retry={s.retryList} />
            )}
          </Show>
          <SessionMap
            mapRef={(el) => (mapRoot = el)}
            source={items()}
            note={note}
            metric={props.metric}
            selected={s.current()?.id}
            onPick={pickSession}
          />
          <SessionList
            rows={s.rows()}
            total={s.total()}
            metric={props.metric}
            currentId={s.current()?.id}
            onPick={s.pick}
          />
        </div>
      </Async>
      <Show when={s.current()}>
        <Async
          ready={s.detailReady()}
          error={s.detailError()}
          skeleton={s.detailSkeleton()}
          cols={rippleCols(props.narrow)}
          rows={4}
          loading="Loading session"
          failed="Couldn't load the session"
          retry={s.retryDetail}
        >
          {/* Switching sessions keeps the previous detail, dimmed, until the next one arrives. */}
          <div
            ref={(el) => (detailRoot = el)}
            class="tu-detail-wrap"
            data-loading={s.detailDim() || undefined}
            onKeyDown={onDetailKeyDown}
          >
            <SessionDetailPanel
              top={s.detailTop()}
              summary={s.detailData()}
              loadDay={s.loadDay}
              range={props.model.rng()}
              metric={props.metric}
              day={undefined}
              tab={s.detailTab()}
              onTab={s.setDetailTab}
              tools={s.tools}
              agentColor={props.agentColor}
              pricingEnabled={props.pricingEnabled}
              pricing={props.pricing()}
              pricingStatus={props.pricingStatus}
              apiPricing={props.apiPricing}
              narrow={props.narrow}
              onBack={returnToMap}
            />
          </div>
        </Async>
      </Show>
    </div>
  )
}
