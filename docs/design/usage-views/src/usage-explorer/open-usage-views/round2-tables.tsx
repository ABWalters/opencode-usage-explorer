/** Round 2 tables: one plain table per dimension, rows focusable, and the selected day's donut. */
import { For, Show } from "solid-js"
import { MODELS, type Part } from "../fixtures/cast.ts"
import { byAgent, byModel, type Metric, type Row, total, value } from "../fixtures/aggregate.ts"
import { byFocus, type Focus, pct } from "./round2-data.ts"
import {
  AgentKey,
  agentColor,
  dayLabel,
  format,
  ModelKey,
  modelColor,
  SectionHead,
  ShareBar,
} from "./shared.tsx"

const keyOf = (kind: "m" | "a", r: Row): Focus =>
  kind === "m" ? `m:${r.index}` : `a:${r.key}`
const colorOf = (kind: "m" | "a", r: Row) =>
  kind === "m" ? modelColor(r.index) : agentColor(r.key)

/**
 * By model or By agent. Clicking a row focuses it: it stays lit, the other rows dim, and the other
 * table and the chart narrow to it. On a selected day the agents' session counts drop, because the
 * Totals response only counts sessions per period.
 */
export function UsageTable(props: {
  kind: "m" | "a"
  parts: Part[]
  metric: Metric
  focus?: Focus
  day?: boolean
}) {
  const m = () => props.metric
  const rows = () => (props.kind === "m" ? byModel(props.parts, m()) : byAgent(props.parts, m()))
  const sum = () => total(props.parts)
  const mine = () => props.focus?.startsWith(`${props.kind}:`)
  return (
    <table class="r2-rows">
      <thead>
        <tr>
          <th>{props.kind === "m" ? "Model" : "Agent"}</th>
          <th class="tu-num">{m() === "cost" ? "Cost" : "Tokens"}</th>
          <th>Share</th>
          <th class="tu-num tu-wide">Output</th>
          <th class="tu-num tu-wide">Cache</th>
          <th class="tu-num">{m() === "cost" ? "Tokens" : "Cost"}</th>
        </tr>
      </thead>
      <tbody>
        <For each={rows()}>
          {(r) => (
            <tr
              tabindex="0"
              style={{ "--c": colorOf(props.kind, r) }}
              data-selected={props.focus === keyOf(props.kind, r) || undefined}
              data-dim={(mine() && props.focus !== keyOf(props.kind, r)) || undefined}
            >
              <td>
                <Show
                  when={props.kind === "a"}
                  fallback={<ModelKey i={r.index} id={r.key} sub={MODELS[r.index]?.provider} />}
                >
                  <AgentKey agent={r.key} sub={props.day ? undefined : `${r.sessions} sessions`} />
                </Show>
              </td>
              <td class="tu-num">{format(value(r, m()), m())}</td>
              <td class="r2-share">
                <ShareBar share={value(r, m()) / value(sum(), m())} color={colorOf(props.kind, r)} />
                <span class="tu-dim">{pct(value(r, m()) / value(sum(), m()))}</span>
              </td>
              <td class="tu-num tu-wide">{format(r.split.output + r.split.reasoning, "tokens")}</td>
              <td class="tu-num tu-wide">
                {format(r.split.cacheRead + r.split.cacheWrite, "tokens")}
              </td>
              <td class="tu-num tu-dim">
                {m() === "cost" ? format(r.tokens, "tokens") : `$${r.cost.toFixed(2)}`}
              </td>
            </tr>
          )}
        </For>
      </tbody>
      <tfoot>
        <tr>
          <td>Total</td>
          <td class="tu-num">{format(value(sum(), m()), m())}</td>
          <td />
          <td class="tu-num tu-wide">
            {format(sum().split.output + sum().split.reasoning, "tokens")}
          </td>
          <td class="tu-num tu-wide">
            {format(sum().split.cacheRead + sum().split.cacheWrite, "tokens")}
          </td>
          <td class="tu-num">
            {m() === "cost" ? format(sum().tokens, "tokens") : `$${sum().cost.toFixed(2)}`}
          </td>
        </tr>
      </tfoot>
    </table>
  )
}

/**
 * The selected day's split as a donut, beside the table it summarises (the table is its legend).
 * Segments follow the table's order; a focused row keeps its segment lit.
 */
export function Donut(props: {
  kind: "m" | "a"
  parts: Part[]
  metric: Metric
  focus?: Focus
  caption: string
}) {
  const m = () => props.metric
  const rows = () => (props.kind === "m" ? byModel(props.parts, m()) : byAgent(props.parts, m()))
  const sum = () => value(total(props.parts), m()) || 1
  const GAP = 0.8
  const segs = () => {
    let at = 0
    return rows().map((r) => {
      const len = (value(r, m()) / sum()) * 100
      const s = { r, at, len: Math.max(len - GAP, 0.4) }
      at += len
      return s
    })
  }
  const mine = () => props.focus?.startsWith(`${props.kind}:`)
  return (
    <figure class="r2-donut" aria-label={`${props.caption} by ${props.kind === "m" ? "model" : "agent"}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle class="r2-donut-track" cx="50" cy="50" r="40" pathLength="100" />
        <For each={segs()}>
          {(s) => (
            <circle
              cx="50"
              cy="50"
              r="40"
              pathLength="100"
              stroke={colorOf(props.kind, s.r)}
              stroke-dasharray={`${s.len} ${100 - s.len}`}
              stroke-dashoffset={`${25 - s.at}`}
              data-dim={(mine() && props.focus !== keyOf(props.kind, s.r)) || undefined}
            />
          )}
        </For>
      </svg>
      <figcaption>
        <b>{format(sum(), m())}</b>
        <span class="tu-dim">{props.caption}</span>
      </figcaption>
    </figure>
  )
}

/**
 * The breakdown block: the lead table with its donut, then the other table. The Model view and an
 * opened session both use it, so a session's breakdown reads exactly like the period's.
 * - `donut`: always draw the donut (final design), not only on a selected day.
 * - `scope`: the donut's caption when no day is selected ("Last 7 days", "This session").
 * - `counts`: show agents' session counts (false inside one session).
 */
export function Tables(props: {
  lead?: "m" | "a"
  parts: Part[]
  metric: Metric
  focus?: Focus
  dayStart?: number
  donut?: boolean
  scope?: string
  counts?: boolean
}) {
  const lead = (): "m" | "a" => props.lead ?? "m"
  const second = (): "m" | "a" => (lead() === "m" ? "a" : "m")
  /** A table is filtered by the other table's focus, never by its own. */
  const partsFor = (kind: "m" | "a") =>
    props.parts.filter(byFocus(props.focus, kind === "m" ? "a" : "m"))
  const when = () => (props.dayStart === undefined ? "" : ` · ${dayLabel(props.dayStart)}`)
  const title = (k: "m" | "a") => `${k === "m" ? "By model" : "By agent"}${when()}`
  const donut = () => props.donut || props.dayStart !== undefined
  const caption = () =>
    props.dayStart === undefined ? (props.scope ?? "") : dayLabel(props.dayStart)
  const quiet = () => props.dayStart !== undefined || props.counts === false
  return (
    <>
      <section class="tu-models r2-table" data-donut={donut() || undefined}>
        <SectionHead title={title(lead())} />
        <div class="r2-split">
          <Show when={donut()}>
            <Donut
              kind={lead()}
              parts={partsFor(lead())}
              metric={props.metric}
              focus={props.focus}
              caption={caption()}
            />
          </Show>
          <UsageTable
            kind={lead()}
            parts={partsFor(lead())}
            metric={props.metric}
            focus={props.focus}
            day={quiet()}
          />
        </div>
      </section>
      <section class="tu-models r2-table">
        <SectionHead
          title={title(second())}
          hint={second() === "a" ? "Subagents count under their own agent" : undefined}
        />
        <UsageTable
          kind={second()}
          parts={partsFor(second())}
          metric={props.metric}
          focus={props.focus}
          day={quiet()}
        />
      </section>
    </>
  )
}
