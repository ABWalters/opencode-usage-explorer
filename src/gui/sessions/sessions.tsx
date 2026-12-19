import { createMemo, Show } from "solid-js"
import { dayName } from "../../model/dates.ts"
import { litSessions, sessionBlocks } from "../../model/session-map.ts"
import type { Metric } from "../../model/unit.ts"
import { rangeName } from "../copy/period.ts"
import { dayMapNote, mapNote } from "../copy/session-map.ts"
import type { SessionsState } from "../state/use-sessions.ts"
import type { TotalsModel } from "../state/totals-model.ts"
import { TOP_ROWS, TOP_WIDE, rippleCols } from "../state/ui.ts"
import { Async } from "../ui/async.tsx"
import { FailedNotice } from "../ui/failed.tsx"
import { SessionDetailPanel } from "./detail.tsx"
import { SessionList } from "./session-list.tsx"
import { DayStrip } from "./strip.tsx"
import { SessionMap } from "./map.tsx"
import type { ApiPricingResult } from "../../wire/api-pricing.ts"

/**
 * Group by Session: the day strip, then the block map of the largest sessions (for the whole period,
 * or for the selected day), the ranked list, and the selected session's detail. The strip and the
 * map read the sessions list and the Totals slices already loaded; nothing here fetches more.
 */
export function Sessions(props: {
  state: SessionsState
  model: TotalsModel
  metric: Metric
  narrow: boolean
  /** The totals for another period are loading. */
  loading: boolean
  /** The hovered bar of the strip, or null. */
  hover: number | null
  onHover: (i: number | null) => void
  /** Picks a day by its start, or clears it when it is already picked. */
  onPickDay: (start: number) => void
  agentColor: (name: string) => string
  pricingEnabled: boolean
  pricing: () => ApiPricingResult | undefined
  pricingStatus?: "loading" | "unavailable"
  apiPricing: import("../state/use-usage.ts").Usage["apiPricing"]
}) {
  const s = props.state
  const bars = () => props.model.bars()
  /** A session split exists for days only: the sessions read counts per local day. */
  const dayMode = () => props.model.bar() === "day"
  const dayIndex = () => (dayMode() ? (props.model.dayIndex() ?? null) : null)
  const dayBar = () => {
    const i = dayIndex()
    return i === null ? undefined : bars()[i]
  }
  const limit = () => (props.narrow ? TOP_ROWS : TOP_WIDE)
  const items = createMemo(() => {
    const b = dayBar()
    return sessionBlocks(
      s.listed(),
      props.metric,
      limit(),
      b ? { start: b.start, total: b.total } : undefined,
    )
  })
  const lit = () => {
    const h = props.hover
    const b = h === null || !dayMode() ? undefined : bars()[h]
    return b ? litSessions(s.listed(), b.start) : undefined
  }
  const note = (drawn: number) => {
    const b = dayBar()
    return b
      ? dayMapNote(dayName(b.start), props.metric)
      : mapNote(drawn, s.total(), rangeName(props.model.rng()), props.metric)
  }
  const average = () => props.model.stats().average
  const peak = () => props.model.stats().peak
  return (
    <div class="tu-explorer">
      <DayStrip
        bars={bars()}
        metric={props.metric}
        unit={props.model.unit()}
        bar={props.model.bar()}
        day={dayIndex()}
        hover={props.hover}
        average={average()}
        peak={peak()}
        loading={props.loading || s.listDim()}
        onHover={props.onHover}
        onPick={(i) => {
          const start = bars()[i]?.start
          if (start !== undefined) {
            props.onPickDay(start)
          }
        }}
      />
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
            source={items()}
            note={note}
            metric={props.metric}
            selected={s.current()?.id}
            lit={lit()}
            onPick={s.pick}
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
          <div class="tu-detail-wrap" data-loading={s.detailDim() || undefined}>
            <SessionDetailPanel
              top={s.detailTop()}
              summary={s.detailData()}
              loadDay={s.loadDay}
              range={props.model.rng()}
              metric={props.metric}
              day={dayBar()?.start}
              tab={s.detailTab()}
              onTab={s.setDetailTab}
              tools={s.tools}
              agentColor={props.agentColor}
              pricingEnabled={props.pricingEnabled}
              pricing={props.pricing()}
              pricingStatus={props.pricingStatus}
              apiPricing={props.apiPricing}
              narrow={props.narrow}
            />
          </div>
        </Async>
      </Show>
    </div>
  )
}
