/**
 * Direction GA · Group-by lens, refined. Today's Totals layout (hero, one day chart, one table)
 * with "Group by: Agent · Model · Session" in place of Totals/Sessions.
 * - One `totals` read keyed by (model, agent, day), agent exact per message, feeds Agent and Model;
 *   Session adds the existing `sessions` read. Subagent usage counts under its own agent in By agent
 *   and rolls into its root session in By session (the detail's By agent tab splits it again).
 * - Rolling periods step back and forward by their own length; "Back to now" returns.
 * - A focused agent or model fills the hero, dims the rest and says its share of the period.
 * - The Agent and Model tables carry a mix bar of the other dimension (from the MX matrix).
 * - Loading: old figures dim, token blocks stack into the day columns (GL1).
 */
import { For, type JSX, Show } from "solid-js"
import { PeriodMenu } from "@ue/src/gui/header/period-menu.tsx"
import { AGENTS, MODELS, NOW, type Part, partsIn, type Range } from "../fixtures/cast.ts"
import {
  byAgent,
  byModel,
  type Metric,
  perDay,
  type Row,
  sessionsOf,
  total,
  value,
} from "../fixtures/aggregate.ts"
import { Scramble, TokenStack } from "./loading.tsx"
import {
  AgentKey,
  agentColor,
  dayLabel,
  format,
  Hero,
  MixBar,
  ModelKey,
  modelColor,
  Panel,
  Pill,
  PlanRing,
  SectionHead,
  Seg,
  ShareBar,
  StackChart,
  weekdayShort,
} from "./shared.tsx"
import "./lens.css"

type Group = "Agent" | "Model" | "Session"
const DAY = 86_400_000
const short = (id: string) => id.replace("claude-", "")

export type LensProps = {
  group: Group
  range: Range
  metric: Metric
  /** Stepped back from now: both arrows live and "Back to now". */
  stepped?: boolean
  /** The selected session, for Group by Session. */
  session?: string
  /** A focused agent (Group by Agent) or model index (Group by Model). */
  focus?: string
  /** The period menu is open. */
  menu?: boolean
  /** "step": the pill moved and the next period loads; "first": nothing loaded yet. */
  loading?: "step" | "first"
  /** What the figures show while a step loads (the period before). */
  shown?: Range
}

export function Lens(props: LensProps) {
  const m = () => props.metric
  const data = () => props.shown ?? props.range
  const all = () => partsIn(data())
  const isAgent = () => props.group === "Agent"
  const keyOf = (p: Part) => (isAgent() ? p.agent : String(p.model))
  const colorOf = (k: string) => (isAgent() ? agentColor(k) : modelColor(Number(k)))
  const nameOf = (k: string) => (isAgent() ? k : (MODELS[Number(k)]?.id ?? k))
  const order = () => (isAgent() ? AGENTS : MODELS.map((_, i) => String(i)))
  const focused = (p: Part) => !props.focus || keyOf(p) === props.focus
  const heroValue = () => value(total(all().filter(focused)), m())
  const days = () => perDay(all(), data(), keyOf)
  const hotIndex = () => days().length - 1
  const unitWord = () => (m() === "cost" ? "Cost" : "Tokens")

  const bars = () =>
    data().days.map((d, i) => {
      const day = days()[i]
      if (props.group === "Session") {
        const mine = all().filter((p) => p.t >= d && p.t < d + DAY)
        const sel = mine.filter((p) => p.session === props.session)
        const rest = mine.filter((p) => p.session !== props.session)
        return {
          label: weekdayShort(d),
          segs: [
            { color: "var(--accent)", v: value(total(sel), m()) },
            { color: "var(--l0)", v: value(total(rest), m()) },
          ],
        }
      }
      return {
        label: weekdayShort(d),
        hot: !props.loading && i === hotIndex(),
        segs: order().map((k) => {
          const u = day?.stack.get(k)
          return {
            color: colorOf(k),
            v: u ? value(u, m()) : 0,
            dim: !!props.focus && k !== props.focus,
          }
        }),
      }
    })

  const pill = () => (
    <Pill
      name={props.stepped ? "7 days" : props.range.name}
      dates={props.range.dates}
      back
      fwd={props.stepped}
      menu={
        props.menu ? (
          <PeriodMenu
            period={{ basis: "relative", span: "week", offset: 0 }}
            now={NOW}
            onPick={() => {}}
          />
        ) : undefined
      }
    />
  )

  const hero = () => (
    <Show
      when={props.loading !== "first"}
      fallback={
        <section class="tu-hero">
          <Scramble cost={m() === "cost"} />
          <div class="tu-caption tu-caption-unit">{pill()}</div>
        </section>
      }
    >
      <div class="ga-hero" data-loading={props.loading === "step" || undefined}>
        <Hero
          value={heroValue()}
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
    </Show>
  )

  return (
    <Panel class="ga">
      <header class="tu-top">
        <div class="tu-top-left">
          <span class="ga-label">Group by</span>
          <Seg label="Group by" options={["Agent", "Model", "Session"]} value={props.group} />
        </div>
        <div class="tu-top-right">
          <PlanRing />
        </div>
      </header>
      {hero()}
      <Show when={props.focus}>
        {(k) => (
          <FocusChip
            name={nameOf(k())}
            mark={
              isAgent() ? (
                <i class="uv-dot" style={{ background: agentColor(k()) }} />
              ) : (
                <i class="uv-sq" style={{ background: modelColor(Number(k())) }} />
              )
            }
            share={heroValue() / value(total(all()), m())}
            of={format(value(total(all()), m()), m())}
          />
        )}
      </Show>
      <section class="tu-chart" data-loading={props.loading === "step" || undefined}>
        <SectionHead
          title={
            props.group === "Session"
              ? `${unitWord()} per day · selected session`
              : `${unitWord()} per day by ${props.group.toLowerCase()}`
          }
        />
        <StackChart
          bars={
            props.loading === "first"
              ? data().days.map((d) => ({ label: weekdayShort(d), segs: [] }))
              : bars()
          }
          metric={m()}
          height={props.group === "Session" ? 120 : 160}
          overlay={
            props.loading ? (
              <TokenStack height={props.group === "Session" ? 120 : 160} label="Loading days" />
            ) : undefined
          }
          readout={
            <Readout
              {...props}
              loadingText={props.loading ? `Counting tokens for ${props.range.dates}…` : undefined}
              last={days()[hotIndex()]}
              order={order()}
              colorOf={colorOf}
              nameOf={nameOf}
              parts={all()}
            />
          }
        />
      </section>
      <Show when={props.loading !== "first"}>
        <div class="ga-body" data-loading={props.loading === "step" || undefined}>
          <Show when={props.group === "Agent"}>
            <MixTable kind="agent" parts={all()} metric={m()} focus={props.focus} />
          </Show>
          <Show when={props.group === "Model"}>
            <MixTable kind="model" parts={all()} metric={m()} focus={props.focus} />
          </Show>
          <Show when={props.group === "Session"}>
            <SessionTable parts={all()} metric={m()} selected={props.session} />
          </Show>
        </div>
      </Show>
    </Panel>
  )
}

/** OV's filter chip, under the hero: what is focused and its share of the period. */
function FocusChip(props: { name: string; mark: JSX.Element; share: number; of: string }) {
  return (
    <div class="ga-focus">
      <span class="ga-focus-chip">
        {props.mark}
        <span>{props.name}</span>
        <button type="button" aria-label="Clear focus">
          ×
        </button>
      </span>
      <span class="tu-dim">
        {Math.round(props.share * 100)}% of {props.of} in this period
      </span>
    </div>
  )
}

function Readout(
  props: LensProps & {
    loadingText?: string
    last?: ReturnType<typeof perDay>[number]
    order: string[]
    colorOf: (k: string) => string
    nameOf: (k: string) => string
    parts: Part[]
  },
) {
  const m = () => props.metric
  const sel = () => props.parts.filter((p) => p.session === props.session)
  const keys = () =>
    props.order.filter((k) => props.last?.stack.get(k) && (!props.focus || k === props.focus))
  return (
    <Show
      when={!props.loadingText}
      fallback={<span class="tu-readout-title">{props.loadingText}</span>}
    >
      <Show
        when={props.group !== "Session"}
        fallback={
          <>
            <span class="tu-readout-title">Selected</span>
            <b>{format(value(total(sel()), m()), m())}</b>
            <span class="tu-dim">
              {Math.round((value(total(sel()), m()) / value(total(props.parts), m())) * 100)}% of
              the period
            </span>
          </>
        }
      >
        <span class="tu-readout-title">{dayLabel(props.last?.day ?? 0)}</span>
        <b>{format(value(props.last?.total ?? { tokens: 0, cost: 0 }, m()), m())}</b>
        <span class="tu-readout-models">
          <For each={keys()}>
            {(k) => (
              <span>
                <i
                  style={{
                    background: props.colorOf(k),
                    "border-radius": props.group === "Agent" ? "50%" : "0",
                  }}
                />
                {props.nameOf(k)} {format(value(props.last?.stack.get(k) as never, m()), m())}
              </span>
            )}
          </For>
        </span>
      </Show>
    </Show>
  )
}

/** The legend for a mix column: the other dimension's colours, in the section head. */
function MixLegend(props: { kind: "agent" | "model" }) {
  return (
    <span class="ga-legend" aria-label="Mix colours">
      <Show
        when={props.kind === "agent"}
        fallback={
          <For each={AGENTS}>
            {(a) => (
              <span>
                <i class="uv-dot" style={{ background: agentColor(a) }} />
                {a}
              </span>
            )}
          </For>
        }
      >
        <For each={MODELS}>
          {(x, i) => (
            <span>
              <i class="uv-sq" style={{ background: modelColor(i()) }} />
              {short(x.id)}
            </span>
          )}
        </For>
      </Show>
    </span>
  )
}

/** By agent (with a model mix) or By model (with an agent mix): one table shape for both. */
function MixTable(props: { kind: "agent" | "model"; parts: Part[]; metric: Metric; focus?: string }) {
  const m = () => props.metric
  const agentRows = () => props.kind === "agent"
  const rows = (): Row[] => (agentRows() ? byAgent(props.parts, m()) : byModel(props.parts, m()))
  const keyOf = (r: Row) => (agentRows() ? r.key : String(r.index))
  const colorOf = (r: Row) => (agentRows() ? agentColor(r.key) : modelColor(r.index))
  const sum = () => total(props.parts)
  const mix = (r: Row) =>
    agentRows()
      ? MODELS.map((_, i) => ({
          color: modelColor(i),
          v: value(total(r.parts.filter((p) => p.model === i)), m()),
        }))
      : AGENTS.map((a) => ({
          color: agentColor(a),
          v: value(total(r.parts.filter((p) => p.agent === a)), m()),
        }))
  return (
    <section class="tu-models ga-table">
      <SectionHead
        title={agentRows() ? "By agent" : "By model"}
        hint={agentRows() ? "Subagents count under their own agent" : "Select a row to focus it"}
        right={<MixLegend kind={props.kind} />}
      />
      <table>
        <thead>
          <tr>
            <th>{agentRows() ? "Agent" : "Model"}</th>
            <th class="tu-wide">{agentRows() ? "Models" : "Agents"}</th>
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
                style={{ "--c": colorOf(r) }}
                data-selected={props.focus === keyOf(r) || undefined}
                data-dim={(props.focus && props.focus !== keyOf(r)) || undefined}
              >
                <td>
                  <Show
                    when={agentRows()}
                    fallback={<ModelKey i={r.index} id={r.key} sub={MODELS[r.index]?.provider} />}
                  >
                    <AgentKey agent={r.key} sub={`${r.sessions} sessions`} />
                  </Show>
                </td>
                <td class="tu-wide">
                  <MixBar class="ga-mix" parts={mix(r)} />
                </td>
                <td class="tu-num">{format(value(r, m()), m())}</td>
                <td class="ga-share">
                  <ShareBar share={value(r, m()) / value(sum(), m())} color={colorOf(r)} />
                  <span class="tu-dim">{Math.round((value(r, m()) / value(sum(), m())) * 100)}%</span>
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
            <td class="tu-wide" />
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
    </section>
  )
}

/**
 * Root sessions only, ranked: subagent usage is already inside each session's figure, so the row
 * names no agents. The detail's By agent tab splits the selected session again.
 */
function SessionTable(props: { parts: Part[]; metric: Metric; selected?: string }) {
  const all = () => sessionsOf(props.parts, props.metric)
  const rows = () => all().slice(0, 8)
  const max = () => value(rows()[0] ?? { tokens: 1, cost: 1 }, props.metric)
  return (
    <section class="tu-models ga-table ga-sessions">
      <SectionHead
        title="By session"
        hint={`Top 8 of ${all().length} · subagent usage included in its session`}
      />
      <table>
        <tbody>
          <For each={rows()}>
            {(r, i) => (
              <tr
                style={{ "--c": modelColor(r.model) }}
                data-selected={r.session.id === props.selected || undefined}
              >
                <td>
                  <span class="ga-sess">
                    <span class="ga-rank">{i() + 1}</span>
                    <i class="uv-sq" style={{ background: modelColor(r.model) }} />
                    <span class="ga-title">{r.session.title}</span>
                  </span>
                </td>
                <td class="tu-dim tu-wide">{dayLabel(r.session.start)}</td>
                <td class="ga-bar">
                  <ShareBar share={value(r, props.metric) / max()} color={modelColor(r.model)} />
                </td>
                <td class="tu-num">{format(value(r, props.metric), props.metric)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Show when={props.selected}>
        <div class="ga-detail">
          <div class="tu-seg tu-tabs" role="tablist" style={{ "--n": 4, "--i": 0 }}>
            <button type="button" role="tab" aria-selected="true">
              By agent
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
          <SessionAgents parts={props.parts} id={props.selected} metric={props.metric} />
        </div>
      </Show>
    </section>
  )
}

/** The selected session's own split by agent, each bar mixed by model. */
function SessionAgents(props: { parts: Part[]; id?: string; metric: Metric }) {
  const mine = () => props.parts.filter((p) => p.session === props.id)
  const rows = () => byAgent(mine(), props.metric)
  const sum = () => value(total(mine()), props.metric)
  return (
    <div class="ga-agentsplit">
      <For each={rows()}>
        {(r) => (
          <div class="ga-agentrow">
            <AgentKey agent={r.key} />
            <MixBar
              class="ga-agentbar"
              parts={MODELS.map((_, i) => ({
                color: modelColor(i),
                v: value(total(r.parts.filter((p) => p.model === i)), props.metric),
              }))}
            />
            <span class="tu-num">{format(value(r, props.metric), props.metric)}</span>
            <span class="tu-dim tu-num">{Math.round((value(r, props.metric) / sum()) * 100)}%</span>
          </div>
        )}
      </For>
    </div>
  )
}
