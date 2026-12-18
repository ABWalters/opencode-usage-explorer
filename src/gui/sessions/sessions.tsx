import { createMemo, Show } from "solid-js"
import { percent } from "../../model/format.ts"
import { dayValues, sessionBars } from "../../model/group.ts"
import { valueOf } from "../../model/unit.ts"
import { chartTitle, OTHER_SESSIONS, SELECTED, shareOfPeriod } from "../copy/group.ts"
import type { SessionsState } from "../state/use-sessions.ts"
import type { Entry, TotalsModel } from "../state/totals-model.ts"
import { rippleCols } from "../state/ui.ts"
import { Async } from "../ui/async.tsx"
import { FailedNotice } from "../ui/failed.tsx"
import { format } from "../../model/format.ts"
import type { Metric } from "../../model/unit.ts"
import { Chart } from "../totals/chart.tsx"
import { SessionDetailPanel } from "./detail.tsx"
import { SessionList } from "./session-list.tsx"

const ENTRIES: Array<Entry> = [
  { name: SELECTED, color: "var(--accent)" },
  { name: OTHER_SESSIONS, color: "var(--l0)" },
]

/**
 * Group by Session: the chart with the selected session against the rest, the ranked top-level
 * sessions, then the selected session's detail.
 */
export function Sessions(props: {
  state: SessionsState
  model: TotalsModel
  metric: Metric
  narrow: boolean
  /** The totals for another period are loading. */
  loading: boolean
  hover: number | null
  onHover: (i: number | null) => void
  agentColor: (name: string) => string
}) {
  const s = props.state
  const mine = () => valueOf(s.current() ?? { tokens: 0, cost: 0 }, props.metric)
  const share = () => (props.model.periodTotal() > 0 ? mine() / props.model.periodTotal() : 0)
  const bars = createMemo(() =>
    sessionBars(
      props.model.bars(),
      dayValues(s.detailDays() ?? [], props.metric),
      share(),
      props.model.bar() === "hour",
    ),
  )
  const activeIndex = () => Math.min(props.hover ?? bars().length - 1, bars().length - 1)
  return (
    <>
      <Chart
        title={chartTitle(props.model.unit(), props.model.bar(), "session")}
        readout={
          <div class="tu-readout" aria-live="polite">
            <span class="tu-readout-title">{SELECTED}</span>
            <strong>{format(mine(), props.metric)}</strong>
            <span class="tu-dim">{shareOfPeriod(percent(mine(), props.model.periodTotal()))}</span>
          </div>
        }
        bars={bars()}
        max={props.model.max()}
        metric={props.metric}
        entries={ENTRIES}
        focus={null}
        activeIndex={activeIndex()}
        labelStep={props.model.labelStep()}
        loading={props.loading || s.listDim()}
        onHover={props.onHover}
      />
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
                tab={s.detailTab()}
                onTab={s.setDetailTab}
                tools={s.tools}
                agentColor={props.agentColor}
                narrow={props.narrow}
              />
            </div>
          </Async>
        </Show>
      </div>
    </>
  )
}
