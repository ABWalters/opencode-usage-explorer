import { createMemo, createSignal, Show } from "solid-js"
import type { JSX } from "solid-js"
import type { SessionDetail } from "../../model/session-detail.ts"
import { valueText } from "../../model/format.ts"
import { timeline } from "../../model/timeline.ts"
import type { Lane } from "../../model/timeline.ts"
import type { Metric } from "../../model/unit.ts"
import type { ModelInfo } from "../../wire/shared.ts"
import { Axis } from "./axis.tsx"
import { Card } from "./card.tsx"
import { BAR_MAX, BAR_MIN, CHIP, FOLD_ABOVE, LANE } from "./constants.ts"
import { unitOf } from "./labels.ts"
import { Lanes } from "./lanes.tsx"
import { Connectors, IdleMarks } from "./marks.tsx"
import { Names } from "./names.tsx"
import { pinnedLane, visibleRows } from "./rows.ts"

type Props = {
  d: SessionDetail
  models: Array<ModelInfo>
  metric: Metric
}

/**
 * When and where subagents ran inside a session. One lane per session in the tree over a shared time
 * axis: the root's own messages as a density strip, each subagent as a bar from its first message to
 * the end of its last, thicker for more usage. Nested subagents sit on indented lanes under their parent,
 * joined by a thin line to the point on the parent's lane where they were dispatched.
 */
export function SubagentTimeline(props: Props) {
  const tl = createMemo(() => timeline(props.d, props.metric))
  const fmt = (n: number) => valueText(n, props.metric)
  const count = () => tl().lanes.length - 1
  const unit = () => unitOf(props.metric)

  // Which lanes are open. Unset means: open when the session has few subagents, folded when it has many.
  const [open, setOpen] = createSignal<Record<number, boolean>>({})
  const isOpen = (l: Lane) => open()[l.unit] ?? count() <= FOLD_ABOVE
  const toggle = (l: Lane) => setOpen({ ...open(), [l.unit]: !isOpen(l) })
  const shown = createMemo(() => visibleRows(tl().lanes, isOpen))

  /** Position along the axis in %, with idle gaps squeezed to short markers. */
  const pct = (ms: number) => Math.min(100, Math.max(0, tl().at(ms) * 100))
  const maxValue = createMemo(() =>
    Math.max(
      1e-12,
      ...tl()
        .lanes.filter((l) => l.depth > 0)
        .map((l) => l.value),
    ),
  )
  const thickness = (l: Lane) => BAR_MIN + (BAR_MAX - BAR_MIN) * Math.sqrt(l.value / maxValue())
  const maxBin = createMemo(() => Math.max(1, ...tl().activity))

  const [hot, setHot] = createSignal<Lane | null>(null)
  const [pinned, setPinned] = createSignal<number | null>(null)
  const card = (): Lane | undefined => hot() ?? pinnedLane(tl().lanes, shown().rowOf, pinned())

  return (
    <div
      class="tu-tl"
      style={{ "--lane": `${LANE}px`, "--chip": `${CHIP}px` } as JSX.CSSProperties}
    >
      <h4>
        Subagents
        <span class="tu-dim"> · {count() === 0 ? "none dispatched" : `${count()} dispatched`}</span>
      </h4>

      <Show when={count() > 0} fallback={<p class="tu-dim">No subagents</p>}>
        <p class="tu-tl-sum">
          <b>{count()}</b> subagent{count() === 1 ? "" : "s"} · own <b>{fmt(tl().own)}</b> ·
          subagents <b>{fmt(tl().subagents)}</b> · total <b>{fmt(tl().total)}</b>
          <span class="tu-dim"> {unit()}</span>
        </p>

        <div class="tu-tl-body">
          <Axis tl={tl()} pct={pct} />
          <Names rows={shown().rows} selected={card()?.unit} isOpen={isOpen} onToggle={toggle} />
          {/* Clears the hover card on leave; the bars are the focusable controls. */}
          <div
            class="tu-tl-plot"
            style={{ height: `${shown().rows.length * LANE}px` }}
            onMouseLeave={() => setHot(null)}
          >
            <IdleMarks idle={tl().idle} pct={pct} />
            <Connectors rows={shown().rows} rowOf={shown().rowOf} pct={pct} />
            <Lanes
              rows={shown().rows}
              selected={card()?.unit}
              activity={tl().activity}
              maxBin={maxBin()}
              thickness={thickness}
              pct={pct}
              fmt={fmt}
              unit={unit()}
              onHover={setHot}
              onPick={setPinned}
            />
          </div>
        </div>

        <Card lane={card()} models={props.models} metric={props.metric} />
      </Show>
    </div>
  )
}
