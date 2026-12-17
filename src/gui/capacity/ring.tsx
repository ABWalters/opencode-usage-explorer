import { Match, Show, Switch, splitProps } from "solid-js"
import type { JSX } from "solid-js"
import { arcShare, hasArc } from "../../model/ring.ts"
import type { RingReading } from "../../model/ring.ts"
import { describeRing } from "../copy/ring.ts"
import { ToneIcon } from "./icons.tsx"

const R = 12
const LENGTH = 2 * Math.PI * R

/**
 * The plan limits ring: a 30 px progress ring whose arc follows the tightest window. Neutral under
 * 80%, amber from 80%, red with "!" at 100%. Old, unreadable or loading data greys it out.
 */
export function Ring(
  props: {
    reading: RingReading
    open?: boolean
    popupId: string
  } & JSX.HTMLAttributes<HTMLButtonElement>,
) {
  const [own, rest] = splitProps(props, ["reading", "open", "popupId"])
  return (
    <button
      type="button"
      {...rest}
      class="tu-hit tu-ring"
      data-tone={own.reading.tone}
      aria-haspopup="dialog"
      aria-controls={own.popupId}
      aria-expanded={own.open ? "true" : "false"}
      aria-label={describeRing(own.reading)}
    >
      <svg viewBox="0 0 30 30" width="30" height="30" aria-hidden="true">
        <circle class="tu-track" cx="15" cy="15" r={R} />
        <Show when={hasArc(own.reading)}>
          <circle
            class="tu-arc"
            cx="15"
            cy="15"
            r={R}
            stroke-dasharray={`${(LENGTH * arcShare(own.reading)) / 100} ${LENGTH}`}
            transform="rotate(-90 15 15)"
          />
        </Show>
      </svg>
      <span class="tu-centre">
        <Switch fallback={<span>··</span>}>
          <Match when={own.reading.tone === "reached"}>!</Match>
          <Match when={own.reading.tone === "ok" || own.reading.tone === "near"}>
            {Math.round(own.reading.used ?? 0)}
          </Match>
          <Match when={own.reading.tone === "stale"}>
            <ToneIcon tone="stale" />
          </Match>
          <Match when={own.reading.tone === "error"}>
            <ToneIcon tone="error" />
          </Match>
        </Switch>
      </span>
    </button>
  )
}
