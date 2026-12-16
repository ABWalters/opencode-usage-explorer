import { For, Show } from "solid-js"
import { span } from "../../model/duration.ts"
import { clock, okWindows, toneOf } from "../../model/capacity.ts"
import type { LimitWindow, ProviderCapacity } from "../../wire/capacity.ts"
import { LABEL, LONG, NAMES, problemText, unavailableText } from "../copy/capacity.ts"
import { RetryButton } from "../ui/retry.tsx"
import { Meter } from "./meter.tsx"

type Reading = { now: number; neutral: boolean }

/** One window as `label gauge percent time-to-reset`. */
function WindowCell(props: { p: ProviderCapacity; w: LimitWindow } & Reading) {
  const reset = () => props.w.resetsAt - props.now
  return (
    <span
      class="cap-win"
      data-tone={props.neutral ? "stale" : toneOf(props.w.used)}
      title={`${NAMES[props.p.id]} ${LONG[props.w.kind]} window resets ${clock(props.w.resetsAt, props.now)}`}
    >
      <span class="tu-dim">{LABEL[props.w.kind]}</span>
      <Meter
        used={props.w.used}
        neutral={props.neutral}
        label={`${NAMES[props.p.id]} ${LONG[props.w.kind]} window used`}
      />
      <span class="cap-val">
        <b class="cap-pct">{Math.round(props.w.used)}% used</b>
        <span class="tu-dim">resets in {span(reset())}</span>
      </span>
    </span>
  )
}

/** A reached window, in words, with when it resets. */
function Reached(props: { w: LimitWindow; now: number }) {
  return (
    <span class="cap-banner" role="status">
      <b class="cap-flag">{LONG[props.w.kind]} limit reached</b> · resets in{" "}
      {span(props.w.resetsAt - props.now)}, {clock(props.w.resetsAt, props.now)}
    </span>
  )
}

/** A provider whose read failed: why, with a retry where trying again can help. */
function Problem(props: { p: Extract<ProviderCapacity, { state: "error" }>; retry: () => void }) {
  const why = () => problemText(props.p)
  return (
    <span class="cap-problem">
      <span>{why().text}</span>
      <Show when={why().retry}>
        <RetryButton onClick={props.retry} />
      </Show>
    </span>
  )
}

const failed = (p: ProviderCapacity) => (p.state === "error" ? p : undefined)

/** One provider: its windows, or why it has none. A provider with no limits at all is disabled. */
export function ProviderRow(props: { p: ProviderCapacity; retry: () => void } & Reading) {
  const windows = () => okWindows(props.p)
  const off = () => unavailableText(props.p)
  return (
    <div
      class="cap-row"
      data-provider={props.p.id}
      data-state={off() ? "unavailable" : props.p.state}
    >
      <b>{NAMES[props.p.id]}</b>
      <Show
        when={!off()}
        fallback={
          <span class="cap-problem">
            <span>{off()?.text}</span>
          </span>
        }
      >
        <Show
          when={props.p.state === "ok"}
          fallback={
            <Show when={failed(props.p)}>{(e) => <Problem p={e()} retry={props.retry} />}</Show>
          }
        >
          <span class="cap-wins">
            <For each={windows()}>
              {(w) => <WindowCell p={props.p} w={w} now={props.now} neutral={props.neutral} />}
            </For>
          </span>
          <Show when={!props.neutral}>
            <For each={windows().filter((w) => toneOf(w.used) === "reached")}>
              {(w) => <Reached w={w} now={props.now} />}
            </For>
          </Show>
        </Show>
      </Show>
    </div>
  )
}
