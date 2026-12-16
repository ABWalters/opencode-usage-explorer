import { Show } from "solid-js"
import { fmtDayTime } from "../../model/dates.ts"
import { usd } from "../../model/format.ts"
import { fmtMs } from "../../model/duration.ts"
import { rowLabel } from "../../model/tools/label.ts"
import { isSub } from "../../model/tools/types.ts"
import type { ToolMetric } from "../../model/tools/types.ts"
import type { Call } from "../../wire/tools.ts"
import { fmtCallTokens } from "../copy/tools.ts"
import { Flag, Name } from "./parts.tsx"

/** A call's name in a row: its command without the set-up. The whole label shows on expand. */
export function CallName(props: { call: Call }) {
  return <Name mono text={rowLabel(props.call.label) || props.call.tool} />
}

/** When and by whom a call ran, and any flag. `tag` leads the line when a list needs one. */
export function CallMeta(props: { call: Call; tag?: string }) {
  return (
    <span class="tu-dim tc-call-meta">
      <Show when={props.tag !== undefined}>
        <span class="tc-tag">{props.tag}</span>
      </Show>
      {fmtDayTime(props.call.at)} · {props.call.agent} <Flag call={props.call} />
    </span>
  )
}

/** The full label, and how the call ran, shown when its row is open. */
export function FullCall(props: { call: Call }) {
  return (
    <>
      <pre class="tc-full">{props.call.label || props.call.tool}</pre>
      <p class="tu-dim tc-full-meta">
        {isSub(props.call) ? "wall " : "ran "}
        {fmtMs(props.call.ms)} · {isSub(props.call) ? "" : "result "}
        {fmtCallTokens(props.call)}
        <Show when={isSub(props.call)}> · {usd(props.call.cost)}</Show>
      </p>
    </>
  )
}

/** One call as two lines: what it ran with how long and how big, then when, who and any flag. */
export function CallLine(props: {
  call: Call
  m?: ToolMetric
  open: boolean
  onToggle: () => void
}) {
  const c = () => props.call
  return (
    <li class="tc-call">
      <button type="button" aria-expanded={props.open} onClick={props.onToggle}>
        <CallName call={c()} />
        <span class="tc-call-v">
          <span classList={{ "tc-on": props.m === "time" }}>{fmtMs(c().ms)}</span> ·{" "}
          <span classList={{ "tc-on": props.m === "tokens" }}>{fmtCallTokens(c())}</span>
        </span>
        <CallMeta call={c()} />
      </button>
      <Show when={props.open}>
        <FullCall call={c()} />
      </Show>
    </li>
  )
}
