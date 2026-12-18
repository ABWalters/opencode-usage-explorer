/**
 * Round 2 · Session view. The block map from the old Sessions tab (the plugin's packRows and
 * tu-block styles) replaces the stacked bars: area is the metric, so the Tokens/Cost toggle is the
 * size toggle. A slim day strip above it selects a day; the map then re-lays that day's sessions,
 * sized by what each used that day, with the rest of the day's usage as one "Other sessions" block.
 */
import { For, Show } from "solid-js"
import { packRows } from "@ue/src/model/pack.ts"
import { MODELS, type Part } from "../fixtures/cast.ts"
import { type Metric, sessionsOf, total, value } from "../fixtures/aggregate.ts"
import { css, onDay } from "./round2-data.ts"
import type { R2Props } from "./round2.tsx"
import { Tables } from "./round2-tables.tsx"
import {
  dayLabel,
  format,
  hhmm,
  modelColor,
  SectionHead,
  weekdayShort,
} from "./shared.tsx"

const GUTTER = 4
const MIN_TILE = 28
const REST = "rest"

type Item = { id: string; title: string; v: number; model: number; first: number }
type Box = Item & { left: number; top: number; width: number; height: number }

/** The plugin's field rule: drop the smallest sessions until every block is readable. */
function layout(items: Item[], width: number, height: number): Box[] {
  for (let n = items.length; ; n--) {
    const tiles = packRows(
      items.slice(0, n).map((s) => ({ id: s.id, value: s.v })),
      width,
      height,
    )
    if (n <= 3 || tiles.every((t) => Math.min(t.w, t.h) >= MIN_TILE)) {
      const byId = new Map(items.map((s) => [s.id, s]))
      return tiles.map((t) => ({
        ...(byId.get(t.id) as Item),
        left: t.x + GUTTER / 2,
        top: t.y + GUTTER / 2,
        width: t.w - GUTTER,
        height: t.h - GUTTER,
      }))
    }
  }
}

export function SessionMap(props: R2Props & { parts: Part[]; dayStart?: number; width?: number }) {
  const m = () => props.metric
  const width = () => props.width ?? 752
  const height = () => Math.min(360, Math.max(200, Math.round(width() * 0.46)))
  /** The sessions read: the period's top sessions (the real read returns 50 per metric). */
  const listed = () => {
    const top = sessionsOf(props.parts, m())
    return top.slice(0, props.cap ?? top.length)
  }
  const dayParts = () =>
    props.dayStart === undefined ? props.parts : props.parts.filter(onDay(props.dayStart))
  /** Per listed session, what it used in view: the period, or the selected day only. */
  const items = (): Item[] => {
    const ids = new Set(listed().map((r) => r.session.id))
    const rows = sessionsOf(dayParts(), m()).filter((r) => ids.has(r.session.id))
    const out: Item[] = rows.map((r) => ({
      id: r.session.id,
      title: r.session.title,
      v: value(r, m()),
      model: r.model,
      first: r.session.start,
    }))
    const rest = value(total(dayParts()), m()) - out.reduce((a, i) => a + i.v, 0)
    if (props.dayStart !== undefined && rest > 0.005 * value(total(dayParts()), m())) {
      out.push({ id: REST, title: "Other sessions", v: rest, model: -1, first: props.dayStart })
    }
    return out
  }
  const boxes = () => layout(items(), width(), height())
  /** Hovering a strip day lights the sessions that ran that day and dims the rest. */
  const hoverDay = () => (props.hover === undefined ? undefined : (props.shown ?? props.range).days[props.hover])
  const lit = () => {
    const d = hoverDay()
    return d === undefined ? undefined : new Set(props.parts.filter(onDay(d)).map((p) => p.session))
  }
  const sessionsShown = () => boxes().filter((b) => b.id !== REST).length
  /** The sessions read counts sessions per period only, so a day's note names no total. */
  const note = () =>
    props.dayStart === undefined
      ? `${listed().length > sessionsShown() ? `Top ${sessionsShown()} of ${listed().length}` : `All ${sessionsShown()}`} sessions · ${props.range.name.toLowerCase()} · block area = ${m()}`
      : `Largest sessions on ${dayLabel(props.dayStart)} · block area = ${m()}`

  return (
    <>
      <DayStrip {...props} parts={props.parts} />
      <section class="r2-map">
        <p class="tu-field-note tu-dim">
          <span class="tu-field-note-text">{note()}</span>
        </p>
        <div class="tu-field" style={{ height: `${height()}px` }} role="group" aria-label="Sessions">
          <For each={boxes()}>
            {(b) => (
              <Block
                box={b}
                metric={m()}
                selected={props.session === b.id}
                lit={lit()?.has(b.id)}
                dim={!!lit() && !lit()?.has(b.id)}
              />
            )}
          </For>
        </div>
      </section>
      <Show when={props.session}>
        {(id) => (
          <SessionDetail
            id={id()}
            parts={props.parts}
            dayStart={props.dayStart}
            metric={m()}
          />
        )}
      </Show>
    </>
  )
}

/** The plugin's tu-block, plus a quiet dashed block for the day's unlisted sessions. */
function Block(props: {
  box: Box
  metric: Metric
  selected: boolean
  lit?: boolean
  dim?: boolean
}) {
  const b = props.box
  const fit = Math.min(b.width, b.height)
  const rest = b.id === REST
  return (
    <button
      type="button"
      class="tu-block"
      classList={{ "r2-rest": rest }}
      data-selected={props.selected || undefined}
      data-lit={props.lit || undefined}
      data-dim={props.dim || undefined}
      aria-pressed={props.selected}
      disabled={rest}
      title={`${b.title} · ${format(b.v, props.metric)}`}
      style={css({
        left: `${b.left}px`,
        top: `${b.top}px`,
        width: `${b.width}px`,
        height: `${b.height}px`,
        "--c": rest ? "var(--faint)" : modelColor(b.model),
      })}
    >
      <Show when={fit >= 70 && b.width >= 96}>
        <span class="tu-block-title">{b.title}</span>
      </Show>
      <Show when={b.width >= 54 && b.height >= 30}>
        <strong>{format(b.v, props.metric)}</strong>
      </Show>
      <Show when={fit >= 96 && !rest}>
        <span class="tu-block-date">{dayLabel(b.first).replace(/^\w+ /, "")}</span>
      </Show>
    </button>
  )
}

/** Days as a slim strip: one quiet bar per day, a button each; the selected day is the accent. */
function DayStrip(props: R2Props & { parts: Part[] }) {
  const m = () => props.metric
  const days = () => (props.shown ?? props.range).days
  const vals = () => days().map((d) => value(total(props.parts.filter(onDay(d))), m()))
  const max = () => Math.max(...vals(), 1)
  return (
    <section class="r2-strip-wrap">
      <SectionHead
        title={`${m() === "cost" ? "Cost" : "Tokens"} per day`}
        right={
          <Show
            when={props.hover !== undefined}
            fallback={<StripStats vals={vals()} days={days()} metric={m()} />}
          >
            <span class="r2-strip-now">
              <b>{dayLabel(days()[props.hover ?? 0] ?? 0)}</b> ·{" "}
              {format(vals()[props.hover ?? 0] ?? 0, m())} · its sessions are lit · click to
              select
            </span>
          </Show>
        }
      />
      <div class="r2-strip">
        <For each={days()}>
          {(d, i) => (
            <button
              type="button"
              class="r2-strip-day"
              aria-pressed={props.day === i()}
              aria-label={`${dayLabel(d)}, ${format(vals()[i()] ?? 0, m())}`}
              data-picked={props.day === i() || undefined}
              data-off={(props.day !== undefined && props.day !== i()) || undefined}
              data-hover={props.hover === i() || undefined}
            >
              <span class="r2-strip-bar">
                <i style={{ height: `${((vals()[i()] ?? 0) / max()) * 100}%` }} />
              </span>
              <span class="uv-x">{weekdayShort(d)}</span>
            </button>
          )}
        </For>
      </div>
    </section>
  )
}

function StripStats(props: { vals: number[]; days: number[]; metric: Metric }) {
  const peak = () => Math.max(...props.vals)
  return (
    <span class="tu-dim">
      avg {format(props.vals.reduce((a, v) => a + v, 0) / props.days.length, props.metric)} a day
      · peak {weekdayShort(props.days[props.vals.indexOf(peak())] ?? 0)}{" "}
      {format(peak(), props.metric)}
    </span>
  )
}

/**
 * The opened block, as the plugin's session detail. Its first tab is Breakdown, the Model view's
 * own block (donut, By model, By agent) scoped to this session and, if one is selected, the day.
 * It replaces the old By agent tab; Cost drivers, Timeline and Tool calls stay as built.
 */
function SessionDetail(props: { id: string; parts: Part[]; dayStart?: number; metric: Metric }) {
  const mine = () => props.parts.filter((p) => p.session === props.id)
  const scoped = () =>
    props.dayStart === undefined ? mine() : mine().filter(onDay(props.dayStart))
  const row = () => sessionsOf(mine(), props.metric)[0]
  const whole = () => total(mine())
  const now = () => total(scoped())
  const partial = () => Math.abs(now().cost - whole().cost) > 1e-9
  return (
    <aside class="tu-detail r2-detail" aria-label="Session detail">
      <div class="tu-seg tu-tabs" role="tablist" style={{ "--n": 4, "--i": 0 }}>
        <button type="button" role="tab" aria-selected="true">
          Breakdown
        </button>
        <button type="button" role="tab">
          Cost drivers
        </button>
        <button type="button" role="tab">
          Timeline
        </button>
        <button type="button" role="tab">
          Tool calls
        </button>
      </div>
      <Show when={row()}>
        {(r) => (
          <div>
            <h3>{r().session.title}</h3>
            <p class="tu-dim">
              <i style={{ background: modelColor(r().model) }} />
              {MODELS[r().model]?.id} · {dayLabel(r().session.start)} {hhmm(r().session.start)}
            </p>
          </div>
        )}
      </Show>
      <div class="tu-detail-cost">
        <strong>{format(now().cost, "cost")}</strong>
        <span class="tu-dim">
          {format(now().tokens, "tokens")} tokens
          {props.dayStart === undefined ? "" : ` · on ${dayLabel(props.dayStart)}`}
        </span>
        <Show when={partial()}>
          <span class="tu-dim">of {format(whole().cost, "cost")} in the whole session</span>
        </Show>
      </div>
      <div class="tu-panel r2-breakdown" data-tab="breakdown" role="tabpanel">
        <Tables
          parts={scoped()}
          metric={props.metric}
          dayStart={props.dayStart}
          donut
          scope="This session"
          counts={false}
        />
      </div>
    </aside>
  )
}
