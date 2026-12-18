/**
 * Round 2 · the built GA lens after the owner's review. Prefix r2-.
 * - Group by is Model · Session (recommended) or Model · Session · Agent; Model is the default.
 * - The chart is the period overview. Hovering a day previews its breakdown; clicking selects it,
 *   and the hero, the donut and both tables then show that day only. The data is the Totals slices
 *   already loaded (day × model × agent), so selecting a day reads nothing new.
 * - Model and agent are two separate tables. Clicking a row focuses it and cross-filters the
 *   other table and the chart; the filter line under the hero says what is showing.
 * - Session view: the block map replaces the stacked bars; a slim day strip selects a day.
 */
import { For, Show } from "solid-js"
import { niceMax } from "@ue/src/model/format.ts"
import { AGENTS, MODELS, type Part, partsIn, type Range } from "../fixtures/cast.ts"
import { type Metric, total, value } from "../fixtures/aggregate.ts"
import { byFocus, type Focus, onDay, pct, short } from "./round2-data.ts"
import { TokenStack } from "./loading.tsx"
import { Tables } from "./round2-tables.tsx"
import { SessionMap } from "./round2-sessions.tsx"
import {
  agentColor,
  dayLabel,
  format,
  Hero,
  modelColor,
  Panel,
  Pill,
  PlanRing,
  SectionHead,
  Seg,
  weekdayShort,
} from "./shared.tsx"
import "./round2.css"

export type { Focus }
export type View = "Model" | "Session" | "Agent"

export type R2Props = {
  view: View
  /** 2: Model · Session (recommended). 3: Model · Session · Agent. */
  groups?: 2 | 3
  range: Range
  metric: Metric
  /** Index of the day under the pointer. */
  hover?: number
  /** Index of the selected day. */
  day?: number
  focus?: Focus
  /** The open session block (Session view). */
  session?: string
  /** The period stepped and the next one loads; `shown` is what is still on screen. */
  loading?: boolean
  shown?: Range
  stepped?: boolean
  /** How many sessions the sessions read returned (the real cap is 50 per metric). */
  cap?: number
  /** Final design: the donut shows the period too, so picking a day never moves the table. */
  donut?: boolean
}


export function Round2(props: R2Props) {
  const m = () => props.metric
  const data = () => props.shown ?? props.range
  const all = () => partsIn(data())
  const dayStart = () => (props.day === undefined ? undefined : data().days[props.day])
  const inDay = () => {
    const d = dayStart()
    return d === undefined ? all() : all().filter(onDay(d))
  }
  const shown = () => inDay().filter(byFocus(props.focus, "m")).filter(byFocus(props.focus, "a"))
  const sum = (ps: Part[]) => value(total(ps), m())
  const options = (): View[] =>
    props.groups === 3 ? ["Model", "Session", "Agent"] : ["Model", "Session"]
  const busy = () => props.loading || undefined

  const pill = () => (
    <Pill
      name={props.stepped ? "7 days" : props.range.name}
      dates={props.range.dates}
      back
      fwd={props.stepped}
    />
  )

  return (
    <Panel class="r2">
      <header class="tu-top">
        <div class="tu-top-left">
          <span class="r2-label">Group by</span>
          <Seg label="Group by" options={options()} value={props.view} />
        </div>
        <div class="tu-top-right">
          <PlanRing />
        </div>
      </header>
      <div class="r2-hero" data-loading={busy()}>
        <Hero
          value={sum(shown())}
          metric={m()}
          pill={pill()}
          after={
            <Show when={props.stepped}>
              <button type="button" class="uv-link">
                Back to now
              </button>
            </Show>
          }
        />
      </div>
      <FilterLine
        day={dayStart()}
        focus={props.focus}
        part={sum(shown())}
        whole={sum(all())}
        metric={m()}
        session={props.view === "Session"}
        loading={props.loading}
      />
      <Show
        when={props.view !== "Session"}
        fallback={<SessionMap {...props} parts={all()} dayStart={dayStart()} />}
      >
        <section class="tu-chart" data-loading={busy()}>
          <SectionHead
            title={`${m() === "cost" ? "Cost" : "Tokens"} per day by ${props.view.toLowerCase()}`}
          />
          <DayChart {...props} parts={all()} days={data().days} />
        </section>
        <div class="r2-body" data-loading={busy()}>
          <Tables
            lead={props.view === "Agent" ? "a" : "m"}
            parts={inDay()}
            metric={m()}
            focus={props.focus}
            dayStart={dayStart()}
            donut={props.donut}
            scope={data().name}
          />
        </div>
      </Show>
    </Panel>
  )
}

/**
 * What the figures show, at body size: the selected day and the focused row as chips, then their
 * share of the period. With nothing selected it says how to narrow down, so the line never jumps.
 */
function FilterLine(props: {
  day?: number
  focus?: Focus
  part: number
  whole: number
  metric: Metric
  session: boolean
  loading?: boolean
}) {
  const any = () => props.day !== undefined || props.focus
  const focusName = () => {
    const f = props.focus
    if (!f) return ""
    return f.startsWith("m:") ? (MODELS[Number(f.slice(2))]?.id ?? "") : f.slice(2)
  }
  return (
    <div class="r2-filter" data-loading={props.loading || undefined}>
      <Show
        when={any()}
        fallback={
          <span class="r2-filter-hint">
            {props.session
              ? "Whole period · select a day to see its sessions"
              : "Whole period · select a day or a row to narrow down"}
          </span>
        }
      >
        <Show when={props.day}>
          {(d) => (
            <span class="r2-chip">
              <i class="r2-chip-day" />
              {dayLabel(d())}
              <button type="button" aria-label="Show the whole period">
                ×
              </button>
            </span>
          )}
        </Show>
        <Show when={props.focus}>
          {(f) => (
            <span class="r2-chip">
              <Show
                when={f().startsWith("m:")}
                fallback={<i class="uv-dot" style={{ background: agentColor(f().slice(2)) }} />}
              >
                <i class="uv-sq" style={{ background: modelColor(Number(f().slice(2))) }} />
              </Show>
              {focusName()}
              <button type="button" aria-label={`Clear ${focusName()}`}>
                ×
              </button>
            </span>
          )}
        </Show>
        <span class="r2-filter-share">
          {format(props.part, props.metric)} of {format(props.whole, props.metric)} ·{" "}
          <b>{pct(props.part / props.whole)}</b> of the period
        </span>
      </Show>
    </div>
  )
}

/** The period overview: one stacked bar per day. Each day is a button; one may be selected. */
function DayChart(props: R2Props & { parts: Part[]; days: number[] }) {
  const m = () => props.metric
  const isAgent = () => props.view === "Agent"
  const keys = () => (isAgent() ? AGENTS : MODELS.map((_, i) => String(i)))
  const keyOf = (p: Part) => (isAgent() ? p.agent : String(p.model))
  const colorOf = (k: string) => (isAgent() ? agentColor(k) : modelColor(Number(k)))
  /** The other dimension's focus filters the bars; this dimension's focus dims the rest. */
  const own = isAgent() ? "a" : "m"
  const filtered = () => props.parts.filter(byFocus(props.focus, own === "a" ? "m" : "a"))
  const dimmed = (k: string) => !!props.focus?.startsWith(`${own}:`) && props.focus.slice(2) !== k
  const cols = () =>
    props.days.map((d) => {
      const mine = filtered().filter(onDay(d))
      return {
        day: d,
        total: value(total(mine), m()),
        segs: keys().map((k) => ({
          k,
          v: value(total(mine.filter((p) => keyOf(p) === k)), m()),
        })),
      }
    })
  const top = () => niceMax(Math.max(...cols().map((c) => c.total), 0))
  const periodSum = () => cols().reduce((a, c) => a + c.total, 0)
  const peak = () => cols().reduce((a, c) => (c.total > a.total ? c : a), cols()[0]!)

  return (
    <div class="uv-chart" style={{ "--h": "170px" }}>
      <div class="tu-readout">
        <Show
          when={!props.loading}
          fallback={
            <span class="tu-readout-title">Counting tokens for {props.range.dates}…</span>
          }
        >
          <span class="tu-readout-title">
            {props.focus?.startsWith(own === "a" ? "m:" : "a:") ? `${focusLabel(props.focus)} · ` : ""}
            {props.range.name}
          </span>
          <b>{format(periodSum(), m())}</b>
          <span class="tu-dim">
            avg {format(periodSum() / props.days.length, m())} a day · peak{" "}
            {weekdayShort(peak().day)} {format(peak().total, m())}
          </span>
        </Show>
      </div>
      <div class="uv-plot">
        <div class="uv-axis">
          <span>{format(top(), m())}</span>
          <span>{format(top() / 2, m())}</span>
          <span>0</span>
        </div>
        <div class="uv-bars r2-bars">
          <Show when={props.loading}>
            <TokenStack height={170} label="Loading days" />
          </Show>
          <For each={cols()}>
            {(c, i) => (
              <button
                type="button"
                class="uv-col r2-col"
                aria-pressed={props.day === i()}
                aria-label={`${dayLabel(c.day)}, ${format(c.total, m())}`}
                data-picked={props.day === i() || undefined}
                data-off={(props.day !== undefined && props.day !== i()) || undefined}
                data-hover={props.hover === i() || undefined}
              >
                <span class="uv-stack">
                  <For each={c.segs.filter((s) => s.v > 0)}>
                    {(s) => (
                      <i
                        data-dim={dimmed(s.k) || undefined}
                        style={{ background: colorOf(s.k), height: `${(s.v / top()) * 100}%` }}
                      />
                    )}
                  </For>
                </span>
                <span class="uv-x">{weekdayShort(c.day)}</span>
                <Show when={props.hover === i()}>
                  <DayTip
                    day={c.day}
                    total={c.total}
                    segs={c.segs}
                    metric={m()}
                    agent={isAgent()}
                    flip={i() >= props.days.length - 2}
                    action={
                      props.day === i()
                        ? "Click to show the whole period"
                        : props.day === undefined
                          ? "Click to show only this day"
                          : "Click to show this day instead"
                    }
                  />
                </Show>
              </button>
            )}
          </For>
        </div>
      </div>
    </div>
  )
}

/** A focused row's display name: the model id or the agent name. */
const focusLabel = (f: Focus) => (f.startsWith("m:") ? short(MODELS[Number(f.slice(2))]?.id ?? "") : f.slice(2))

/** The hover preview: the day's breakdown next to its bar, and what a click does. */
function DayTip(props: {
  day: number
  total: number
  segs: { k: string; v: number }[]
  metric: Metric
  agent: boolean
  flip: boolean
  action: string
}) {
  const rows = () => props.segs.filter((s) => s.v > 0).sort((a, b) => b.v - a.v)
  return (
    <span class="tu-float r2-tip" data-flip={props.flip || undefined} role="tooltip">
      <span class="r2-tip-head">
        <b>{dayLabel(props.day)}</b>
        <b>{format(props.total, props.metric)}</b>
      </span>
      <For each={rows()}>
        {(s) => (
          <span class="r2-tip-row">
            <Show
              when={props.agent}
              fallback={<i class="uv-sq" style={{ background: modelColor(Number(s.k)) }} />}
            >
              <i class="uv-dot" style={{ background: agentColor(s.k) }} />
            </Show>
            <span>{props.agent ? s.k : short(MODELS[Number(s.k)]?.id ?? "")}</span>
            <span class="tu-num">{format(s.v, props.metric)}</span>
            <span class="tu-num tu-dim">{pct(s.v / props.total)}</span>
          </span>
        )}
      </For>
      <span class="r2-tip-foot">{props.action}</span>
    </span>
  )
}
