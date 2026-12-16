import { For, Show } from "solid-js"
import { span } from "../../model/duration.ts"
import { okWindows, tightest, toneOf } from "../../model/capacity.ts"
import type { ProviderCapacity } from "../../wire/capacity.ts"
import { NAMES, SHORT, unavailableText } from "../copy/capacity.ts"
import { staleNote } from "../copy/ring.ts"
import type { Limits } from "../state/use-capacity.ts"
import { Refresh } from "./refresh.tsx"
import { ProviderRow } from "./rows.tsx"

/** One provider, one line: a tone dot, its tightest window and when it resets. */
function Line(props: { p: ProviderCapacity; now: number; stale: boolean }) {
  const w = () => tightest(okWindows(props.p))
  const off = () => unavailableText(props.p)
  const tone = () => (props.stale ? "stale" : toneOf(w()?.used ?? 0))
  return (
    <div class="tu-tip-line" data-provider={props.p.id} data-tone={w() ? tone() : "off"}>
      <i class="tu-tip-dot" aria-hidden="true" />
      <b>{NAMES[props.p.id]}</b>
      <Show when={w()} fallback={<span class="tu-dim">{off()?.short ?? "unavailable"}</span>}>
        {(win) => (
          <>
            <span class="tu-tip-used">
              {SHORT[win().kind]} {Math.round(win().used)}% used
            </span>
            <span class="tu-dim">resets in {span(win().resetsAt - props.now)}</span>
          </>
        )}
      </Show>
    </div>
  )
}

/** The hover and focus tooltip: a dark chip with the tightest window per account. */
export function LimitsTip(props: { limits: Limits; providers: Array<ProviderCapacity> }) {
  return (
    <div class="tu-float tu-card tu-tip" role="tooltip" id="tu-tip">
      <For each={props.providers}>
        {(p) => <Line p={p} now={props.limits.now()} stale={props.limits.stale()} />}
      </For>
      <Show when={props.limits.stale()}>
        <span class="tu-dim tu-tip-note">{staleNote(props.limits.readAt())}</span>
      </Show>
    </div>
  )
}

/** The id of the click popover, which the ring names in `aria-controls`. */
export const MENU_ID = "tu-menu"

/** The click popover: every window per provider (or why not), and the refresh. */
export function LimitsMenu(props: { limits: Limits; providers: Array<ProviderCapacity> }) {
  const l = () => props.limits
  return (
    <div
      class="tu-float tu-card tu-pop"
      role="dialog"
      aria-label="Plan limits"
      id={MENU_ID}
      tabindex="-1"
    >
      <div class="cap-head">
        <h2>Plan limits</h2>
        <Refresh limits={l()} />
      </div>
      <div class="cap-rows">
        <For each={props.providers}>
          {(p) => (
            <ProviderRow p={p} now={l().now()} neutral={l().stale()} retry={() => l().refresh()} />
          )}
        </For>
      </div>
    </div>
  )
}
