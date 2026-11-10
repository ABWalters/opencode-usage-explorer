import { Show } from "solid-js"
import type { Range } from "../../model/range.ts"
import type { Metric, ModelInfo } from "../../types.ts"
import type { SessionsState } from "../state/use-sessions.ts"
import { Indexing, LoadFailed, RefreshFailed } from "../states/notices.tsx"
import { heatWeeks, RippleGrid } from "../states/skeleton.tsx"
import { SessionDetailPanel } from "./detail.tsx"
import { Grid } from "./grid.tsx"

/** The Sessions body: the block field for the range, then the selected session's detail. */
export function Sessions(props: {
  state: SessionsState
  models: ModelInfo[]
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
      <Show
        when={s.listReady()}
        fallback={
          <Show when={s.listError() || s.listSkeleton()}>
            <Show
              when={s.listError()}
              fallback={
                <RippleGrid cols={heatWeeks(props.narrow)} rows={8} label="Loading sessions" />
              }
            >
              {(message) => (
                <LoadFailed
                  label="Couldn't load sessions"
                  message={message()}
                  retry={s.retryList}
                />
              )}
            </Show>
          </Show>
        }
      >
        <div class="tu-grid-wrap" data-loading={s.listDim() || undefined}>
          <Show when={s.listError()}>
            {(message) => <RefreshFailed message={message()} retry={s.retryList} />}
          </Show>
          <p class="tu-field-note tu-dim">
            <span class="tu-field-note-text">
              {`${count()} sessions · ${props.range.name} · block area = ${props.metric}`}
            </span>
            <Show when={s.listIndexing()}>
              <Indexing />
            </Show>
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
        <Show when={s.current()}>
          <Show
            when={s.detailReady()}
            fallback={
              <Show when={s.detailError() || s.detailSkeleton()}>
                <Show
                  when={s.detailError()}
                  fallback={
                    <RippleGrid cols={heatWeeks(props.narrow)} rows={4} label="Loading session" />
                  }
                >
                  {(message) => (
                    <LoadFailed
                      label="Couldn't load the session"
                      message={message()}
                      retry={s.retryDetail}
                    />
                  )}
                </Show>
              </Show>
            }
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
          </Show>
        </Show>
      </Show>
    </div>
  )
}
