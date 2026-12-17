/**
 * Building blocks every direction shares, on the plugin's real CSS and components: the panel box,
 * the pixel hero, the unit toggle, the plan limits ring and the period pill's look.
 * Colour means model (the plugin's --tu-m* palette); agents use an ink ramp and round dots.
 */
import { For, type JSX, Show } from "solid-js"
import { Ring } from "@ue/src/gui/capacity/ring.tsx"
import { Caret } from "@ue/src/gui/header/glyphs.tsx"
import { UnitToggle } from "@ue/src/gui/header/unit-toggle.tsx"
import { PixelDigits } from "@ue/src/gui/states/pixel-digits.tsx"
import { compact, format, niceMax, usd } from "@ue/src/model/format.ts"
import type { AgentId } from "../fixtures/cast.ts"
import type { Metric } from "../fixtures/aggregate.ts"
import "./shared.css"

export { compact, format, usd }

/** The fixed box the host gives the side panel, with the plugin's scroll root and column. */
export function Panel(props: { children: JSX.Element; class?: string }) {
  return (
    <div class="sb-panel">
      <div class="tu-wrap">
        <div class={`tu ${props.class ?? ""}`}>{props.children}</div>
      </div>
    </div>
  )
}

export const PlanRing = () => <Ring reading={{ tone: "ok", used: 41 }} popupId="uv-limits" />

export const modelColor = (i: number) => `var(--tu-m${i})`
const AGENT_INK: Record<AgentId, number> = { build: 84, plan: 58, explore: 36, general: 20 }
export const agentColor = (a: string) =>
  `color-mix(in srgb, var(--ink) ${AGENT_INK[a as AgentId] ?? 50}%, var(--bg))`

export const ModelKey = (props: { i: number; id: string; sub?: string }) => (
  <span class="uv-key">
    <i class="uv-sq" style={{ background: modelColor(props.i) }} />
    <span class="uv-key-name">{props.id}</span>
    <Show when={props.sub}>
      <small>{props.sub}</small>
    </Show>
  </span>
)

export const AgentKey = (props: { agent: string; sub?: string }) => (
  <span class="uv-key">
    <i class="uv-dot" style={{ background: agentColor(props.agent) }} />
    <span class="uv-key-name">{props.agent}</span>
    <Show when={props.sub}>
      <small>{props.sub}</small>
    </Show>
  </span>
)

export const AgentChip = (props: { agent: string; n?: number }) => (
  <span class="uv-chip">
    <i class="uv-dot" style={{ background: agentColor(props.agent) }} />
    {props.agent}
    <Show when={(props.n ?? 1) > 1}>
      <span class="uv-chip-n">×{props.n}</span>
    </Show>
  </span>
)

/** The period pill's look (period-pill.css), with arrows that may both be live. */
export function Pill(props: {
  name: string
  dates: string
  back?: boolean
  fwd?: boolean
  /** The open menu, drawn under the trigger. */
  menu?: JSX.Element
}) {
  return (
    <div class="tu-pp">
      <button type="button" class="tu-pp-arrow" aria-label="Previous period" disabled={!props.back}>
        ‹
      </button>
      <div class="tu-pp-menu">
        <button
          type="button"
          class="tu-pp-trigger"
          aria-haspopup="menu"
          aria-expanded={props.menu ? "true" : "false"}
        >
          <span>
            {props.name}
            <span class="tu-pp-dates"> · {props.dates}</span>
          </span>
          <Caret />
        </button>
        {props.menu}
      </div>
      <button type="button" class="tu-pp-arrow" aria-label="Next period" disabled={!props.fwd}>
        ›
      </button>
    </div>
  )
}

/** The pixel hero with the pill centred under it and the unit toggle to its right. */
export function Hero(props: {
  value: number
  metric: Metric
  pill: JSX.Element
  after?: JSX.Element
}) {
  const text = () => format(props.value, props.metric)
  return (
    <section class="tu-hero" aria-label={`Total ${props.metric}`}>
      <PixelDigits value={text()} label={`${text()} ${props.metric}`} />
      <div class="tu-caption tu-caption-unit">
        <span class="tu-caption-side" aria-hidden="true" />
        {props.pill}
        <span class="tu-caption-after">
          <UnitToggle metric={props.metric} onToggle={() => {}} />
          {props.after}
        </span>
      </div>
    </section>
  )
}

/** A horizontal 100% bar of parts. */
export const MixBar = (props: { parts: { color: string; v: number }[]; class?: string }) => {
  const sum = () => props.parts.reduce((a, p) => a + p.v, 0) || 1
  return (
    <span class={`uv-mix ${props.class ?? ""}`}>
      <For each={props.parts.filter((p) => p.v > 0)}>
        {(p) => <i style={{ background: p.color, width: `${(p.v / sum()) * 100}%` }} />}
      </For>
    </span>
  )
}

/** The plugin's share bar (models-table.css), coloured. */
export const ShareBar = (props: { share: number; color: string }) => (
  <span class="tu-share-bar">
    <i style={{ width: `${Math.round(props.share * 100)}%`, background: props.color }} />
  </span>
)

export type Bar = {
  label: string
  segs: { color: string; v: number; dim?: boolean }[]
  hot?: boolean
}

/** Stacked bars over days, with a round axis; the readout sits above, like the Totals chart. */
export function StackChart(props: {
  bars: Bar[]
  metric: Metric
  height?: number
  readout?: JSX.Element
  /** Laid over the plot while the next period loads. */
  overlay?: JSX.Element
}) {
  const top = () =>
    niceMax(Math.max(...props.bars.map((b) => b.segs.reduce((a, s) => a + s.v, 0)), 0))
  const h = () => props.height ?? 170
  return (
    <div class="uv-chart" style={{ "--h": `${h()}px` }}>
      <Show when={props.readout}>
        <div class="tu-readout">{props.readout}</div>
      </Show>
      <div class="uv-plot">
        <div class="uv-axis">
          <span>{format(top(), props.metric)}</span>
          <span>{format(top() / 2, props.metric)}</span>
          <span>0</span>
        </div>
        <div class="uv-bars">
          {props.overlay}
          <For each={props.bars}>
            {(b) => (
              <div class="uv-col" data-hot={b.hot || undefined}>
                <div class="uv-stack">
                  <For each={b.segs.filter((s) => s.v > 0)}>
                    {(s) => (
                      <i
                        data-dim={s.dim || undefined}
                        style={{ background: s.color, height: `${(s.v / top()) * 100}%` }}
                      />
                    )}
                  </For>
                </div>
                <span class="uv-x">{b.label}</span>
              </div>
            )}
          </For>
        </div>
      </div>
    </div>
  )
}

export const SectionHead = (props: { title: string; hint?: string; right?: JSX.Element }) => (
  <div class="tu-section-head">
    <div class="tu-head-left">
      <h2>{props.title}</h2>
      <Show when={props.hint}>
        <span class="tu-dim tu-hint">{props.hint}</span>
      </Show>
    </div>
    {props.right}
  </div>
)

/** A segmented pill on the plugin's .tu-seg, sized to its words. */
export function Seg(props: { label: string; options: string[]; value: string; class?: string }) {
  return (
    <div
      class={`tu-seg uv-seg ${props.class ?? ""}`}
      role="tablist"
      aria-label={props.label}
      style={{ "--n": props.options.length, "--i": props.options.indexOf(props.value) }}
    >
      <For each={props.options}>
        {(o) => (
          <button type="button" role="tab" aria-selected={o === props.value}>
            {o}
          </button>
        )}
      </For>
    </div>
  )
}

export const weekdayShort = (ms: number) =>
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(ms).getDay()] ?? ""
export const dayLabel = (ms: number) =>
  `${weekdayShort(ms)} ${new Date(ms).getDate()} Dec`
export const hhmm = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}
