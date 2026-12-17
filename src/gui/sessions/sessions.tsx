import { Show } from "solid-js"
import type { Range } from "../../model/range.ts"
import type { Metric } from "../../model/unit.ts"
import { rangeName } from "../copy/period.ts"
import type { ModelInfo } from "../../wire/shared.ts"
import type { SessionsState } from "../state/use-sessions.ts"
import { rippleCols } from "../state/ui.ts"
import { Async } from "../ui/async.tsx"
import { FailedNotice } from "../ui/failed.tsx"
import { SessionDetailPanel } from "./detail.tsx"
import { Grid } from "./grid.tsx"

/** The Sessions body: the block field for the range, then the selected session's detail. */
export function Sessions(props: {
  state: SessionsState
  models: Array<ModelInfo>
  range: Range
  metric: Metric
  narrow: boolean
}) {
  const s = props.state
  const count = () => {
    const shown = s.shown()
    const total = s.total()
    return total > shown ? `Top ${shown} of ${total}` : `All ${total}`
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
          <p class="tu-field-note tu-dim">
            <span class="tu-field-note-text">
              {`${count()} sessions · ${rangeName(props.range)} · block area = ${props.metric}`}
            </span>
          </p>
          <Grid
            boxes={s.boxes()}
            height={s.height()}
            metric={props.metric}
            currentId={s.current()?.id}
            models={props.models}
            busy={s.listLoading()}
            observe={s.observeField}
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
              range={props.range}
              metric={props.metric}
              tab={s.detailTab()}
              onTab={s.setDetailTab}
              tools={s.tools}
              narrow={props.narrow}
            />
          </div>
        </Async>
      </Show>
    </div>
  )
}
