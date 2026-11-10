import { Show } from "solid-js"
import { fmtDayTime } from "../../model/dates.ts"
import { fmtCallTokens, fmtCost, fmtMs } from "../../model/tools/format.ts"
import { rowLabel } from "../../model/tools/label.ts"
import { type Call, isSub, type Metric } from "../../model/tools/types.ts"
import { Flag, Name } from "./parts.tsx"

/** The command of a label without its set-up, for a row; the whole label shows on expand. */
export const firstLine = rowLabel

/** The full label, and how the call ran, shown when its row is open. */
export function FullCall(props: { call: Call }) {
  return (
    <>
      <pre class="tc-full">{props.call.label || props.call.tool}</pre>
      <p class="tu-dim tc-full-meta">
        {isSub(props.call) ? "wall " : "ran "}
        {fmtMs(props.call.ms)} · {isSub(props.call) ? "" : "result "}
        {fmtCallTokens(props.call)}
        <Show when={isSub(props.call)}> · {fmtCost(props.call.cost)}</Show>
      </p>
    </>
  )
}

/** One call as two lines: what it ran with how long and how big, then when, who and any flag. */
export function CallLine(props: { call: Call; m?: Metric; open: boolean; onToggle: () => void }) {
  const c = () => props.call
  return (
    <li class="tc-call">
      <button type="button" aria-expanded={props.open} onClick={props.onToggle}>
        <Name mono text={firstLine(c().label) || c().tool} />
        <span class="tc-call-v">
          <span classList={{ "tc-on": props.m === "time" }}>{fmtMs(c().ms)}</span> ·{" "}
          <span classList={{ "tc-on": props.m === "tokens" }}>{fmtCallTokens(c())}</span>
        </span>
        <span class="tu-dim tc-call-meta">
          {fmtDayTime(c().at)} · {c().agent} <Flag call={c()} />
        </span>
      </button>
      <Show when={props.open}>
        <FullCall call={c()} />
      </Show>
    </li>
  )
}
